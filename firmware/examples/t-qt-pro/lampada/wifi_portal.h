// Configuração do Wi-Fi pela própria placa: sem rede salva (ou sem conseguir conectar nela),
// a placa cria uma rede com portal cativo em http://192.168.4.1.
// Usa as globais `server` e `prefs` do sketch.
#pragma once
#include <DNSServer.h>

static const uint32_t PORTAL_RETRY_MS = 3 * 60 * 1000;  // sem ninguém no portal, reinicia e tenta a rede salva

static DNSServer dns;
static bool portalActive = false;
static String networkOptions;  // <option> das redes encontradas

String escapeHtml(const String &text) {
  String out;
  for (size_t i = 0; i < text.length(); i++) {
    char c = text[i];
    if (c == '&') out += "&amp;";
    else if (c == '<') out += "&lt;";
    else if (c == '>') out += "&gt;";
    else if (c == '"') out += "&quot;";
    else if (c == '\'') out += "&#39;";
    else out += c;
  }
  return out;
}

void scanNetworks() {
  networkOptions = "";
  int found = WiFi.scanNetworks();
  for (int i = 0; i < found; i++)
    if (WiFi.SSID(i).length()) networkOptions += "<option value=\"" + escapeHtml(WiFi.SSID(i)) + "\">";
  WiFi.scanDelete();
}

void sendPortalPage(const String &message) {
  String page = F("<!DOCTYPE html><html lang='pt-BR'><head><meta charset='utf-8'>"
                  "<meta name='viewport' content='width=device-width,initial-scale=1'><title>Wi-Fi da lâmpada</title>"
                  "<style>body{font-family:sans-serif;background:#111;color:#eee;max-width:360px;margin:0 auto;padding:16px;text-align:center}"
                  "input,button{font-size:1em;padding:10px;margin:6px 0;width:100%;box-sizing:border-box;border-radius:8px;border:1px solid #555}"
                  "input{background:#1c1c1c;color:#eee}a{color:#8cf}</style></head><body><h2>Configurar Wi-Fi</h2>");
  if (message.length()) page += "<p>" + escapeHtml(message) + "</p>";
  page += F("<form method='POST' action='/wifi'>"
            "<input name='ssid' list='networks' placeholder='Nome da rede (2,4 GHz)' maxlength='32' autocapitalize='off' required>"
            "<datalist id='networks'>");
  page += networkOptions;
  page += F("</datalist><input name='password' type='password' placeholder='Senha' maxlength='63'>"
            "<button>Salvar e conectar</button></form><p><a href='/scan'>Procurar redes de novo</a></p></body></html>");
  server.send(200, "text/html; charset=utf-8", page);
}

void handleWifiSave() {
  String ssid = server.arg("ssid");
  String password = server.arg("password");
  // WPA exige 8–63 caracteres; vazia = rede aberta
  if (ssid.length() < 1 || ssid.length() > 32 || (password.length() && (password.length() < 8 || password.length() > 63))) {
    sendPortalPage("Nome ou senha inválidos (a senha tem de 8 a 63 caracteres).");
    return;
  }
  prefs.putString("ssid", ssid);
  prefs.putString("pass", password);
  server.send(200, "text/html; charset=utf-8",
              "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
              "<p>Salvo. A placa vai reiniciar e conectar; o IP aparece na tela.</p>");
  delay(1500);
  ESP.restart();
}

void forgetWiFi() {
  prefs.remove("ssid");
  prefs.remove("pass");
  delay(500);
  ESP.restart();
}

// Cria a rede da placa. A senha muda a cada boot e só aparece na tela.
void startPortal(const String &apName, const String &message) {
  portalActive = true;
  WiFi.disconnect();
  WiFi.mode(WIFI_AP_STA);  // STA só para procurar redes
  scanNetworks();

  char apPassword[9];
  snprintf(apPassword, sizeof(apPassword), "%08lu", (unsigned long)(esp_random() % 100000000UL));
  WiFi.softAP(apName.c_str(), apPassword);
  dns.start(53, "*", WiFi.softAPIP());  // qualquer endereço leva ao portal

  server.on("/", HTTP_GET, [message]() { sendPortalPage(message); });
  server.on("/wifi", HTTP_POST, handleWifiSave);
  server.on("/scan", HTTP_GET, []() {
    scanNetworks();
    sendPortalPage("");
  });
  server.onNotFound([]() {
    server.sendHeader("Location", "http://" + WiFi.softAPIP().toString() + "/");
    server.send(302);
  });
  server.begin();

  lv_obj_t *screen = lv_scr_act();
  lv_obj_clean(screen);
  lv_obj_t *label = lv_label_create(screen);
  lv_obj_set_style_text_align(label, LV_TEXT_ALIGN_CENTER, 0);
  lv_label_set_text_fmt(label, "Rede Wi-Fi:\n%s\nSenha:\n%s\nAbra:\n%s",
                        apName.c_str(), apPassword, WiFi.softAPIP().toString().c_str());
  lv_obj_center(label);
  Serial.printf("Portal: rede %s, abra http://%s (senha na tela)\n", apName.c_str(), WiFi.softAPIP().toString().c_str());
}

void handlePortal() {
  dns.processNextRequest();
  server.handleClient();

  // A rede salva pode ter voltado (ex.: roteador demorou a ligar depois de uma queda de energia)
  static uint32_t lastClientAt = millis();
  if (WiFi.softAPgetStationNum() > 0) lastClientAt = millis();
  if (prefs.isKey("ssid") && millis() - lastClientAt > PORTAL_RETRY_MS) ESP.restart();
}
