// Armazenamento em memória: tudo é zerado quando o control reinicia.
export const store = {
  devices: new Map(), // id -> { id, name, type, status, manifest, state }  (publicados pelo hub)
  schedules: [],      // { id, device_id, action, value, time, recurrence, confirmed, last_run }
  messages: [],       // { role, text, calls }  (avisos de agendamento têm também id e source)
  actionLog: [],      // { device_id, action, ok, at }  (usado pela regra de intervalo mínimo)
  nextScheduleId: 1,
};
