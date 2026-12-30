# Arquitectura

## Visión general

```
Dispositivo (PWA)                                   Servidor (Express · Vercel)
┌──────────────────────────────┐   push / pull    ┌──────────────────────────────┐
│ React + Zustand              │ ───────────────▶ │ /api/sync/push  (LWW + dueño) │
│ persistido en IndexedDB      │ ◀─────────────── │ /api/sync/pull  (incremental) │
│ syncManager (cola _is_dirty) │                  │ PostgreSQL vía Prisma         │
└──────────────────────────────┘                  └──────────────────────────────┘
```

## Estado local

- `useAppStore` guarda tareas en un diccionario `Record<id, TaskItem>` (acceso O(1)) y listas, ciclos y secciones en arrays. Todo se persiste en IndexedDB con el middleware `persist` de Zustand (clave `reminders-storage`, versión con migraciones).
- Cada mutación marca el registro con `_is_dirty: true` e incrementa `version`/`updated_at` (`TaskRepository`).
- Los borrados de tareas y secciones son *soft delete* (`deleted_at`). Las listas y ciclos borrados salen de la interfaz al instante y quedan como `tombstones` hasta que el servidor confirma el borrado; así no «resucitan» en la siguiente sincronización. Borrar una lista manda sus tareas a la papelera (recuperables 30 días) y admite deshacer.

## Sincronización

1. **Push:** se envían los registros sucios (tareas en lotes de 400). Al terminar, solo se limpia el flag de los que no cambiaron mientras la petición estaba en vuelo, para no perder ediciones concurrentes.
2. **Pull:** devuelve lo modificado desde el último `serverTime` (con un minuto de margen, por lo que se estuviera guardando en ese momento), borrados incluidos. La descarga completa (`lastToken=0`) trae solo lo que queda, con la lista de IDs activos para reconciliar.
3. **Conflictos:** Last-Write-Wins por `version` y, a igualdad, por `updated_at`, tanto en el cliente como en el servidor. Si el servidor tiene una versión más nueva, rechaza la entrante y la devuelve en `stale` para que el cliente la adopte.
4. **Disparadores:** cambios locales (debounce de 400 ms), al abrir la app, al volver a ella o recuperar la conexión, y un sondeo con la pestaña visible: cada 60 s, o cada 20 s durante los cinco minutos siguientes a un cambio. Con la app oculta no se pregunta. Hay eventos SSE cuando el servidor es persistente (en Vercel el canal responde 204).
5. **Hasta dónde se ha bajado** vive con los datos (`syncCursor`: hora, marca y última descarga completa), así que abrir la app solo pide lo nuevo. Una vez al día se baja todo por si algo se hubiera perdido.
6. **Si la nube no responde** (`503` con `code: 'db_down'`), la app trabaja con lo del dispositivo, lo dice («Nube en pausa») y vuelve a probar cada cinco minutos; lo pendiente se sube solo.

### Lo que gasta la base de datos

El plan gratuito de Neon tiene dos topes al mes, y al llegar a cualquiera la para hasta el siguiente: 5 GB que salen de ella y 100 horas de cómputo (400 encendida con el tamaño mínimo; se duerme tras cinco minutos sin consultas). Vercel pone otros dos: 10 GB que salen de las funciones y un millón de lecturas y 200.000 escrituras de su memoria, en trozos de 8 KB. En diciembre de 2026 se agotó el primero, así que:

- **Preguntar no cuesta nada.** Cada cuenta tiene una marca en la memoria compartida de Vercel (`server/shared.ts`) que cambia con cada escritura. Quien pregunta trae la suya (`mark`) y, si es la misma, recibe `unchanged` sin que se toque la base de datos. Caduca a las tres horas, por si algo se escribió sin pasar por este servidor. `fresh=1` (sincronizar a mano) siempre la mira.
- **Se lee solo lo que cambia.** `server/db.ts` envuelve Prisma y recuerda cómo está cada cuenta: una copia entera más lo cambiado desde entonces, cifrado con `JWT_SECRET` y a la vista de todas las funciones. Si el recuento no cuadra, o una vez al día, se lee todo de nuevo.
- **Una escritura deja todo listo.** Después de contestar, con la base de datos aún despierta, el servidor lee lo nuevo: los demás dispositivos y Helen lo reciben sin volver a despertarla.
- **Lo borrado para siempre deja una marca** sin su contenido (`tombstone`), para que se enteren los demás dispositivos; la limpieza mensual la quita a los 90 días.
- **Está medido.** `server/usage.ts` cuenta lo que sale y el tiempo despierta (`GET /api/usage`, «Datos» en la app) y al 70 % avisa una vez al mes. Es una cuenta propia y aproximada: la buena es la de Neon.
- **Función y base de datos, juntas:** `regions` en `vercel.json` tiene que ser la región de la base de datos.

### Diario

`JournalEntry` guarda lo que va con fecha y no es una tarea: peso y medidas (`body`), ánimo (`mood`) y lo hablado con Helen (`talk`). `GET` y `POST /api/journal` (`server/routes/journal.ts`): gana la entrada de `updatedAt` más reciente, `q` busca sin acentos y `since` reparte por `savedAt`, la hora en que llegó al servidor. En el dispositivo, peso y ánimo siguen en `localStorage` y `src/sync/journalSync.ts` los sube y baja al abrir, al apuntar algo y detrás de cada sincronización; si la marca de la cuenta no ha cambiado, no pregunta.

### Aislamiento entre cuentas

Los IDs los genera el cliente y algunos son fijos (`compras`, `caducidades`, `cycle_day`…). En base de datos la clave primaria es `${userId}:${clientId}`, de modo que dos cuentas nunca comparten fila; hacia el cliente siempre se devuelve el ID original. Las filas antiguas con ID sin prefijo se siguen leyendo y actualizando si pertenecen al usuario.

## Autenticación

- Contraseñas con bcrypt (mínimo 8 caracteres) y migración transparente de contraseñas heredadas.
- JWT HS256 con caducidad de 30 días y renovación deslizante (cabecera `X-Refreshed-Token`). `JWT_SECRET` es obligatorio en producción.
- Cada token lleva una huella del hash de la contraseña (`pv`): al cambiarla o restablecerla, el resto de sesiones deja de valer y la actual recibe un token nuevo.
- Recuperación de contraseña con enlace firmado de 30 minutos y un solo uso (firmado con el hash actual de la contraseña), enviado por email mediante Resend.
- Límite de intentos por IP y por email en login y recuperación (en memoria, *best-effort* en serverless).
- Pase para Helen: `POST /api/auth/handoff` da a quien tiene sesión un JWT de 60 s (`purpose: 'handoff'`, no vale como sesión) y `POST /api/auth/handoff/redeem` lo canjea. Helen abre `/?en=helen#pase=…&ir=…` en un marco: `src/utils/embed.ts` quita el fragmento de la dirección, `src/sync/helenPass.ts` entra y lleva al destino, y sin almacenamiento la app sigue en memoria. Solo pueden enmarcarla los orígenes de `frame-ancestors` (`vercel.json`).
- Si la sesión caduca, la app pide volver a entrar pero conserva los cambios locales; si entra otra cuenta en el mismo dispositivo, se limpian los datos de la anterior.

## Avisos y calendario

- `shared/periodicity.js` es la única definición de «qué frecuencia tiene un recordatorio» (prefijo del título, `cycle_id`, lista o sección y su sección padre) y de qué rondas tocan cada día: las semanales en el día elegido, la mensual el primero de esos días del mes y la anual, el de enero. La usan la app (TypeScript, tipos en `periodicity.d.ts`) y el servidor.
- `server/notifications.js` decide qué avisos mandar a cada suscripción (función pura, probada en `tests/unit/notifications.test.js`): un resumen al día a la hora elegida y las alertas con hora, agrupadas. Lo ya hecho en su periodo no cuenta, con las fechas en la zona horaria del usuario.
- `/api/cron/notify` (Vercel Cron a diario; la acción de GitHub se lanza a mano, protegido con `CRON_SECRET`) carga tareas, listas, secciones y el día semanal sincronizado en `User.preferences.weeklyTasksDay`.
- Tareas en segundo plano (lavadora, horno…): el dispositivo registra su hora de fin en `POST /api/push/timers` (guardada en `PushSubscription.sentLog.timers`) y `/api/cron/notify` manda el aviso al terminar, con una precisión igual a la cadencia del cron (10 min con GitHub Actions). Sin avisos activados, el propio dispositivo avisa en cuanto la app vuelve a ejecutarse.
- `src/utils/calendar.ts` calcula el calendario (recordatorios con fecha, renovaciones previstas y rondas pendientes) sin React; la vista es `src/components/views/CalendarView.tsx`.

## Entrenamiento y motor de patrones

- Módulo opcional «Entrenamiento» (oculto por defecto en la barra lateral; también en Spotlight y en el menú de usuario). Datos propios en `useTrainingStore` (`training-storage`), **solo en el dispositivo**: no se sincronizan con el servidor y se vacían únicamente si entra otra cuenta real.
- Modelo en `src/models/Training.ts`; biblioteca de ejercicios con alternativas en `src/data/exerciseLibrary.ts`; plantillas (PPL, torso/pierna, cuerpo completo, 5 días) en `src/data/routineTemplates.ts`.
- `src/utils/sessionMachine.ts` es un reductor puro de la sesión en directo (`READY → IN_SET → RESTING → EXERCISE_TRANSITION → COMPLETED`). El descanso se guarda como instante absoluto (`restEndsAt`), así que sobrevive a recargas y a la app en segundo plano; la sesión sin terminar se retoma desde la vista.
- `src/utils/strength.ts`: 1RM (Epley), tonelaje, récords, sugerencia de carga por RIR, volumen semanal por músculo, fatiga y descarga. Todo puro y probado en `tests/unit/training.test.ts`.
- `src/utils/patternEngine.ts` convierte eventos (`rest_extended`, `rest_skipped`, `task_postponed`, `time_delta`…) en propuestas con umbrales explícitos (`PATTERN_RULES`): mínimo de observaciones, de días y de consistencia. Nada cambia sin un toque del usuario en `InsightCard` (Aceptar / Más tarde / Ahora no); lo rechazado no vuelve durante 30 días.
- Las pausas guiadas entre tareas son opcionales por lista (`CustomList.guidedBreaks`, `breakSeconds`, ajuste en la configuración de la lista) y las usa `ListSequenceMode`.

## Interfaz

- Componentes por dominio en `src/components`. La capa `src/styles/polish.css` se carga al final y unifica tipografía (Inter/SF), paleta clara y oscura estilo iOS, barra lateral y columna de lectura.
- `confirmDialog()` / `notify()` sustituyen a `window.confirm/alert` con diálogos accesibles propios.
- Iconos de lista centralizados en `src/constants/icons.ts` (acepta nombres heredados).

## Calidad

- `tests/unit` (Vitest): API completa contra un Prisma en memoria (`tests/support/memoryPrisma.js`), lógica de fusión, NLP, avisos y calendario.
- `tests/*.spec.ts` (Playwright): flujos de interfaz. En CI corren contra un PostgreSQL efímero, nunca contra producción.
