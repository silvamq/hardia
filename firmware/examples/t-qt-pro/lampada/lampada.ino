// Lâmpada RGB simulada no LilyGO T-QT Pro, conectada ao Hadia Hub (perfil 1, spec/protocol.md).
// A tela é a lâmpada; a página web na porta 80 configura o hub e mostra o estado.
// O Wi-Fi é configurado pela rede que a própria placa cria (wifi_portal.h).

#include <lvgl.h>
/* WiFi e WebServer precisam vir antes de TFT_eSPI, que senão esconde o tipo FS */
#include <WiFi.h>
#include <WebServer.h>
#include <TFT_eSPI.h>
#include <Preferences.h>
#include <WebSocketsClient.h>
#include <ArduinoJson.h>

#include "web_page.h"

static const uint16_t WEB_PORT = 80;
static const uint16_t DEFAULT_HUB_PORT = 4000;
static const uint32_t WIFI_TIMEOUT_MS = 20000;  // sem conectar no boot, abre o portal
static const uint32_t FORGET_HOLD_MS = 3000;    // botão esquerdo segurado esquece o Wi-Fi

static const uint16_t SCREEN_W = 128;
static const uint16_t SCREEN_H = 128;

static const uint8_t PIN_BTN_L = 0;   // BOOT: liga/desliga
static const uint8_t PIN_BTN_R = 47;  // próxima cor

// ---- Lâmpada
struct Color { const char *name; uint32_t rgb; };
static const Color COLORS[] = {
  { "branco",   0xFFFFFF },
  { "vermelho", 0xFF0000 },
  { "verde",    0x00FF00 },
  { "azul",     0x0000FF },
  { "amarelo",  0xFFD000 },
  { "laranja",  0xFF7000 },
  { "roxo",     0x8000FF },
  { "rosa",     0xFF3090 },
};
static const uint8_t COLOR_COUNT = sizeof(COLORS) / sizeof(COLORS[0]);

static bool lampOn = false;
static uint8_t colorIndex = 0;
static uint8_t brightness = 100;

// ---- Rede
WebServer server(WEB_PORT);
WebSocketsClient hub;
Preferences prefs;

static String deviceId;  // lampada-tqt-xxxx (fim do MAC)
static String hubHost;
static uint16_t hubPort = DEFAULT_HUB_PORT;
static bool hubStarted = false;
static bool hubConnected = false;
static bool wifiEverConnected = false;

#include "wifi_portal.h"

// ---- Tela
TFT_eSPI tft = TFT_eSPI(SCREEN_W, SCREEN_H);
static lv_disp_draw_buf_t drawBuf;
static lv_color_t pixels[SCREEN_W * 10];
static lv_obj_t *hubLabel, *bulb, *bulbLabel, *ipLabel;

void flushDisplay(lv_disp_drv_t *disp, const lv_area_t *area, lv_color_t *colors) {
  uint32_t w = area->x2 - area->x1 + 1;
  uint32_t h = area->y2 - area->y1 + 1;
  tft.startWrite();
  tft.setAddrWindow(area->x1, area->y1, w, h);
  tft.pushColors((uint16_t *)&colors->full, w * h, false);
  tft.endWrite();
  lv_disp_flush_ready(disp);
}

// Cor atual com o brilho aplicado
lv_color_t lampColor() {
  uint32_t rgb = COLORS[colorIndex].rgb;
  uint8_t r = ((rgb >> 16) & 0xFF) * brightness / 100;
  uint8_t g = ((rgb >> 8) & 0xFF) * brightness / 100;
  uint8_t b = (rgb & 0xFF) * brightness / 100;
  return lv_color_make(r, g, b);
}

void createUI() {
  lv_obj_t *screen = lv_scr_act();
  lv_obj_set_style_bg_color(screen, lv_color_black(), 0);
  lv_obj_set_style_text_color(screen, lv_color_white(), 0);

  hubLabel = lv_label_create(screen);
  lv_obj_align(hubLabel, LV_ALIGN_TOP_MID, 0, 4);

  bulb = lv_obj_create(screen);
  lv_obj_set_size(bulb, 72, 72);
  lv_obj_set_style_radius(bulb, LV_RADIUS_CIRCLE, 0);
  lv_obj_set_style_border_width(bulb, 2, 0);
  lv_obj_clear_flag(bulb, LV_OBJ_FLAG_SCROLLABLE);
  lv_obj_align(bulb, LV_ALIGN_CENTER, 0, -2);

  bulbLabel = lv_label_create(bulb);
  lv_obj_center(bulbLabel);

  ipLabel = lv_label_create(screen);
  lv_label_set_text(ipLabel, "Wi-Fi...");
  lv_obj_align(ipLabel, LV_ALIGN_BOTTOM_MID, 0, -4);
}

void refreshUI() {
  bool lit = lampOn && brightness > 0;
  lv_color_t color = lit ? lampColor() : lv_color_hex(0x202020);
  lv_obj_set_style_bg_color(bulb, color, 0);
  lv_obj_set_style_border_color(bulb, lit ? color : lv_color_hex(0x606060), 0);
  lv_obj_set_style_shadow_color(bulb, color, 0);
  lv_obj_set_style_shadow_width(bulb, lit ? 20 : 0, 0);

  if (lit) lv_label_set_text_fmt(bulbLabel, "%u%%", brightness);
  else lv_label_set_text(bulbLabel, "OFF");
  lv_obj_set_style_text_color(bulbLabel, lit && lv_color_brightness(color) > 128 ? lv_color_black() : lv_color_white(), 0);

  lv_label_set_text(hubLabel, hubConnected ? "Hub: on" : (hubHost.length() ? "Hub: off" : "Hub: ?"));
  lv_obj_set_style_text_color(hubLabel, lv_color_hex(hubConnected ? 0x40FF80 : 0xFFA040), 0);
}

// ---- Protocolo Hadia
void addState(JsonObject state) {
  state["energia"] = lampOn ? "ligada" : "desligada";
  state["cor"] = COLORS[colorIndex].name;
  state["brilho"] = brightness;
}

void sendJson(JsonDocument &doc) {
  String out;
  serializeJson(doc, out);
  hub.sendTXT(out);
}

// Anuncia o device: manifesto + estado. Enviado ao conectar e a cada mudança.
void sendRegister() {
  if (!hubConnected) return;
  JsonDocument doc;
  doc["t"] = "register";
  doc["firmware"] = deviceId;

  JsonObject dev = doc["devices"].add<JsonObject>();
  dev["id"] = deviceId;
  dev["name"] = "Lâmpada T-QT";
  dev["type"] = "Lâmpada";
  dev["status"] = "online";
  addState(dev["state"].to<JsonObject>());

  JsonObject manifest = dev["manifest"].to<JsonObject>();
  manifest["description"] = "Lâmpada RGB dimerizável simulada na tela de um LilyGO T-QT Pro.";
  manifest["profile"] = "firmware-via-hub";
  manifest["rules"].to<JsonArray>();

  JsonObject actions = manifest["actions"].to<JsonObject>();
  actions["ligar"]["set"]["energia"] = "ligada";
  actions["desligar"]["set"]["energia"] = "desligada";

  JsonObject dim = actions["definir_brilho"].to<JsonObject>();
  dim["description"] = "Liga e ajusta o brilho.";
  dim["param"]["type"] = "number";
  dim["param"]["min"] = 0;
  dim["param"]["max"] = 100;
  dim["param"]["unit"] = "%";
  dim["set"]["energia"] = "ligada";
  dim["set_param"] = "brilho";

  for (uint8_t i = 0; i < COLOR_COUNT; i++) {
    JsonObject a = actions[String("cor_") + COLORS[i].name].to<JsonObject>();
    a["description"] = String("Liga e muda a cor para ") + COLORS[i].name + ".";
    a["set"]["energia"] = "ligada";
    a["set"]["cor"] = COLORS[i].name;
  }

  sendJson(doc);
}

void stateChanged() {
  refreshUI();
  sendRegister();
}

// Executa uma ação (vinda do hub ou da página). Retorna "" se deu certo, senão o motivo da recusa.
String runAction(const String &action, bool hasValue, float value) {
  if (action == "ligar") {
    lampOn = true;
  } else if (action == "desligar") {
    lampOn = false;
  } else if (action == "definir_brilho") {
    if (!hasValue) return "\"definir_brilho\" requer valor numérico (0–100 %).";
    if (!(value >= 0 && value <= 100)) return "Valor fora do permitido (0–100 %).";
    brightness = lroundf(value);
    lampOn = true;
  } else {
    int found = -1;
    for (uint8_t i = 0; i < COLOR_COUNT; i++)
      if (action == String("cor_") + COLORS[i].name) found = i;
    if (found < 0) return "Ação \"" + action + "\" não existe.";
    colorIndex = found;
    lampOn = true;
  }
  Serial.printf("Lampada: %s, %s, %u%%\n", lampOn ? "ligada" : "desligada", COLORS[colorIndex].name, brightness);
  return "";
}

void handleInvoke(JsonDocument &msg) {
  String action = msg["action"] | "";
  String error;
  if (deviceId != (msg["device_id"] | "")) error = "Device não existe neste firmware.";
  else error = runAction(action, msg["value"].is<float>(), msg["value"] | 0.0f);

  JsonDocument res;
  res["t"] = "res";
  res["id"] = msg["id"];
  JsonObject result = res["result"].to<JsonObject>();
  result["ok"] = error.length() == 0;
  if (error.length()) result["error"] = error;
  else addState(result["state"].to<JsonObject>());
  sendJson(res);

  if (error.length() == 0) stateChanged();
}

void onHubEvent(WStype_t type, uint8_t *payload, size_t length) {
  if (type == WStype_CONNECTED) {
    hubConnected = true;
    Serial.printf("Conectado ao hub %s:%u\n", hubHost.c_str(), hubPort);
    stateChanged();
  } else if (type == WStype_DISCONNECTED) {
    if (hubConnected) Serial.println("Hub desconectado; reconectando...");
    hubConnected = false;
    refreshUI();
  } else if (type == WStype_TEXT) {
    JsonDocument msg;
    if (deserializeJson(msg, payload, length)) return;  // JSON inválido é ignorado
    if (msg["t"] == "invoke") handleInvoke(msg);
  }
}

// (Re)conecta com o endereço atual. A biblioteca reconecta sozinha e responde aos pings.
void connectHub() {
  if (hubStarted) hub.disconnect();
  hubStarted = false;
  hubConnected = false;
  if (hubHost.length()) {
    hub.begin(hubHost, hubPort, "/firmware");
    hub.onEvent(onHubEvent);
    hub.setReconnectInterval(5000);
    hubStarted = true;
  }
  refreshUI();
}

// ---- Página web
// Aceita "192.168.0.10", "meu-mac.local" ou "http://192.168.0.10:4000/"
bool parseHubAddress(String input, String &host, uint16_t &port) {
  input.trim();
  int scheme = input.indexOf("://");
  if (scheme >= 0) input = input.substring(scheme + 3);
  int slash = input.indexOf('/');
  if (slash >= 0) input = input.substring(0, slash);
  int colon = input.indexOf(':');
  if (colon >= 0) {
    long p = input.substring(colon + 1).toInt();
    if (p < 1 || p > 65535) return false;
    port = p;
    input = input.substring(0, colon);
  }
  if (input.length() > 63) return false;
  for (size_t i = 0; i < input.length(); i++) {
    char c = input[i];
    if (!isalnum((unsigned char)c) && c != '.' && c != '-') return false;
  }
  host = input;  // vazio desliga a conexão com o hub
  return true;
}

void sendStatus() {
  JsonDocument doc;
  doc["id"] = deviceId;
  doc["wifi"] = WiFi.SSID();
  doc["hub"]["host"] = hubHost;
  doc["hub"]["port"] = hubPort;
  doc["hub"]["connected"] = hubConnected;
  addState(doc["state"].to<JsonObject>());
  String out;
  serializeJson(doc, out);
  server.send(200, "application/json", out);
}

void handleHubConfig() {
  String host;
  uint16_t port = DEFAULT_HUB_PORT;
  if (!parseHubAddress(server.arg("address"), host, port)) {
    server.send(400, "text/plain", "Endereço inválido.");
    return;
  }
  hubHost = host;
  hubPort = port;
  prefs.putString("host", hubHost);
  prefs.putUShort("port", hubPort);
  connectHub();
  sendStatus();
}

void handleLamp() {
  String error = runAction(server.arg("action"), server.hasArg("value"), server.arg("value").toFloat());
  if (error.length()) {
    server.send(400, "text/plain", error);
    return;
  }
  stateChanged();
  sendStatus();
}

// ---- Wi-Fi e botões
// Rotas da lâmpada, só depois de conectar (o portal usa as próprias rotas)
void startWebServer() {
  server.on("/", HTTP_GET, []() { server.send_P(200, "text/html; charset=utf-8", WEB_PAGE); });
  server.on("/api/status", HTTP_GET, sendStatus);
  server.on("/api/hub", HTTP_POST, handleHubConfig);
  server.on("/api/lamp", HTTP_POST, handleLamp);
  server.on("/api/wifi/forget", HTTP_POST, []() {
    server.send(200, "text/plain", "ok");
    forgetWiFi();
  });
  server.begin();
}

void checkWiFi() {
  static bool wasConnected = false;
  bool connected = WiFi.status() == WL_CONNECTED;
  if (connected == wasConnected) return;
  wasConnected = connected;

  if (connected) {
    if (!wifiEverConnected) startWebServer();
    wifiEverConnected = true;
    String ip = WiFi.localIP().toString();
    lv_label_set_text(ipLabel, ip.c_str());
    Serial.printf("Pagina web: http://%s\n", ip.c_str());
    connectHub();
  } else {
    lv_label_set_text(ipLabel, "Wi-Fi...");
    Serial.println("Wi-Fi desconectado");
    if (hubStarted) hub.disconnect();
    hubStarted = false;
    hubConnected = false;
    refreshUI();
  }
}

struct Button {
  uint8_t pin;
  bool last = HIGH, state = HIGH;
  uint32_t changedAt = 0;

  // true uma vez por aperto (debounce de 30 ms)
  bool pressed() {
    bool reading = digitalRead(pin);
    if (reading != last) {
      last = reading;
      changedAt = millis();
    }
    if (millis() - changedAt < 30 || reading == state) return false;
    state = reading;
    return state == LOW;
  }
};
static Button leftButton{ PIN_BTN_L };
static Button rightButton{ PIN_BTN_R };

// Botões locais também mudam o estado e avisam o hub
void checkButtons() {
  if (leftButton.pressed()) {
    lampOn = !lampOn;
    stateChanged();
  }
  if (leftButton.state == LOW && millis() - leftButton.changedAt > FORGET_HOLD_MS) {
    lv_label_set_text(ipLabel, "Solte...");
    lv_timer_handler();
    while (digitalRead(PIN_BTN_L) == LOW) delay(10);  // GPIO0 é o BOOT: reinicia só depois de solto
    forgetWiFi();
  }
  if (rightButton.pressed()) {
    colorIndex = (colorIndex + 1) % COLOR_COUNT;
    lampOn = true;
    stateChanged();
  }
}

void setup() {
  Serial.begin(115200);
  pinMode(PIN_BTN_L, INPUT_PULLUP);
  pinMode(PIN_BTN_R, INPUT_PULLUP);

  lv_init();
  tft.begin();
  tft.setRotation(2);
  lv_disp_draw_buf_init(&drawBuf, pixels, NULL, SCREEN_W * 10);
  static lv_disp_drv_t driver;
  lv_disp_drv_init(&driver);
  driver.hor_res = SCREEN_W;
  driver.ver_res = SCREEN_H;
  driver.flush_cb = flushDisplay;
  driver.draw_buf = &drawBuf;
  lv_disp_drv_register(&driver);

  prefs.begin("hadia", false);
  hubHost = prefs.getString("host", "");
  hubPort = prefs.getUShort("port", DEFAULT_HUB_PORT);

  createUI();
  refreshUI();

  char id[24];
  snprintf(id, sizeof(id), "lampada-tqt-%04x", (uint16_t)(ESP.getEfuseMac() >> 32));
  deviceId = id;
  Serial.printf("Device: %s\n", id);

  WiFi.persistent(false);  // as credenciais ficam só no Preferences
  String ssid = prefs.getString("ssid", "");
  if (ssid.length()) {
    WiFi.mode(WIFI_STA);
    WiFi.begin(ssid.c_str(), prefs.getString("pass", "").c_str());
  } else {
    startPortal("Hadia-" + deviceId.substring(deviceId.length() - 4), "");
  }
}

void loop() {
  if (portalActive) {
    handlePortal();
  } else {
    checkButtons();
    checkWiFi();
    server.handleClient();
    if (hubStarted) hub.loop();
    if (!wifiEverConnected && millis() > WIFI_TIMEOUT_MS)
      startPortal("Hadia-" + deviceId.substring(deviceId.length() - 4),
                  "Não foi possível conectar a \"" + prefs.getString("ssid", "") + "\".");
  }
  lv_timer_handler();
  delay(5);
}
