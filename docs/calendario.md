# Recordatorios en el calendario del iPhone

En **Integraciones › Calendario** se suscribe una vez el calendario del iPhone o del iPad. Desde entonces, al poner fecha a un recordatorio aparece «También en mi calendario». Lo que se marque sale en Calendario y avisa el propio teléfono, aunque la app esté cerrada.

- **Avisos:** los que tenga puestos el recordatorio; si no tiene, un mes, una semana, 2 días, 1 día y 12 horas antes, y a su hora. Lo que es para todo el día avisa como si fuera a las 9.
- **Solo lectura:** se cambia y se completa en la app; al completarlo, desaparece del calendario.
- **Privacidad:** la dirección va firmada y es la llave. Quien la tenga puede leer lo que se haya marcado. Cambiar `JWT_SECRET` anula todas.
- **Base de datos:** el iPhone pregunta cada cierto tiempo. Si no hay cambios, el servidor contesta sin consultarla.

## Lo que no se ofrece, y por qué

- **Google Calendar por enlace:** descarta los avisos de un calendario suscrito. Para Google está el archivo `.ics`.
- **Apple Recordatorios:** no hay forma oficial de escribir en ella desde una web.

Código: `server/calendarFeed.ts` y `server/routes/calendar.ts`.
