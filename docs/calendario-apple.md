# Calendario y Apple Reminders: diseño y estado

Pedido de Eneko (2026-12-31): desde su PWA, poder sincronizar Apple Reminders
y su propio calendario. Si marca algo a mano en la PWA, que ella misma pueda
notificar o meterlo también al calendario si se le pide. Motivo: la
notificación de la PWA no es tan sólida como la del sistema; Apple Reminders
quiere tenerlo casi vacío (solo lo efímero y tachable) y lo fechado que hay
que esperar va a calendario con avisos escalonados (un mes, una semana,
2 días, 1 día y 12 h antes).

## Hecho en esta rama: feed ICS suscrito

- `GET /api/calendar/feed-url` (con sesión) devuelve la URL de suscripción.
- `GET /api/calendar/:token.ics` sirve un VCALENDAR de solo lectura con las
  tareas `calendarSync: true` con `dueDate` y sin completar. Apple Calendar
  (webcal) y Google Calendar lo refrescan solos; los VALARM dan el aviso
  nativo escalonado. Si la tarea trae `alerts` propias se usan esas; si no,
  40320/10080/2880/1440/720 minutos, solo los que queden por delante.
- Token HMAC del userId con el secreto del servidor: sin filas nuevas ni
  migración. Rotar `JWT_SECRET` revoca todos los feeds.
- Egress: ETag por conteo + última actualización y `Cache-Control` de 15 min;
  un refresco sin cambios responde 304 sin traer payloads de Neon.

Falta de UI: interruptor «Avisar también en el calendario» en el editor de
tarea (pone `calendarSync`) y botón «Suscribir calendario» en Integraciones
que enseñe la URL. Sin eso, el opt-in solo se puede poner por API/MCP.

## No hecho: Apple Reminders

Apple no ofrece API pública para que una PWA/web escriba en Apple Reminders.
Vías reales, por orden de solidez:

1. **CalDAV iCloud con VTODO** (caldav.icloud.com, contraseña específica de
   app): Reminders sincroniza listas como calendarios VTODO. Frágil: Apple lo
   ha ido cerrando, exige guardar una credencial de iCloud cifrada y el
   mapeo lista↔calendario es delicado. No implementar sin decidirlo Eneko.
2. **Atajos de iOS**: un atajo que lea un endpoint propio y cree/borre
   recordatorios. Sin servidor nuevo, pero depende de que el atajo se ejecute
   (automatización por hora/lugar) y no es bidireccional fiable.
3. **App nativa/compañera**: EventKit completo, coste alto.

Recomendación: con el feed ICS el aviso ya es nativo y sólido; Apple
Reminders queda para lo efímero que Eneko apunte ahí a mano. Revisar CalDAV
solo si echa en falta tachar desde Reminders.

## Criterio de cierre

- Eneko se suscribe al feed en Apple Calendar y ve una caducidad con sus
  avisos escalonados; al completar la tarea en la PWA desaparece del feed.
- Interruptor en el editor de tarea y URL en Integraciones.
- Decisión registrada sobre Apple Reminders (CalDAV / Atajos / nada).
