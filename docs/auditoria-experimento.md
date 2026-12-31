# Auditoría del experimento: guarda de regresión anti-egress

Rama `experimento/guarda-egress`, sobre `main` en `7bc629a` (merge del #40).
Experimento autorizado por Eneko: rama y PR abiertas, sin fusionar y sin tocar producción.
Este documento es para quien audite el PR (Claude Code o Eneko) con criterio exigente:
qué vale, qué no vale y cuándo se cierra.

## Corrección de la premisa

El encargo partía del estado del #39 («sondeo 60 s, pull incremental solo ids»). Eso ya no
es el código real: el #40, fusionado el 2026-12-30, lo sustituyó.

- Sondeo (`src/sync/syncManager.ts`): `POLL_SECONDS = { active: 20, idle: 60, paused: 300 }`.
  Los 20 s tras un cambio no son una regresión: «sin novedades» se contesta desde la marca
  de la cuenta en memoria compartida, sin tocar Neon (`nothingNew` en
  `server/routes/sync.ts`). Una guarda ingenua de «nunca menos de 60 s» fallaría contra el
  código correcto y empujaría a empeorar la latencia sin ahorrar egress.
- Pull incremental: ya no selecciona payloads para contar. El servidor recuerda la cuenta
  (`server/db.ts`), lee de Neon solo lo cambiado y el snapshot incremental es
  `{ isFull: false }`, sin `counts` ni `listTaskCounts` (esos solo van en la descarga
  completa, calculados sobre filas ya leídas).

## Qué ya estaba guardado (no se duplica)

Antes de escribir nada se comprobó que ya existían guardas de comportamiento fuertes:

- `tests/unit/cloudPolling.test.ts`: 10 preguntas en 600 s en reposo, 3 en 60 s tras un
  cambio, 0 con la app oculta, reapertura sin descarga completa, descarga completa una vez
  al día, y el cliente obedece el `next` del servidor.
- `tests/unit/cloudUsage.test.js`: «sin novedades» = cero consultas a la base de datos
  (`asked` vacío tras 5 preguntas), el incremental devuelve solo lo cambiado, tras una
  escritura solo se leen las filas cambiadas (3 de 41), y las descargas siguientes no
  despiertan a nadie.
- `tests/unit/taskMoveAndSyncIntegrity.test.ts`: el pull incremental no trae
  `listTaskCounts` ni `activeTaskIds`; el completo sí.

Por tanto, añadir otro script estático que busque `setInterval` o `select: { payload }`
sería duplicar con peor señal: el egress real ya se mide contando consultas y filas.

## Qué añade este experimento (el hueco real)

1. **Sin memoria compartida, freno de 300 s** (`cloudUsage.test.js`, nuevo). Si la caché
   compartida de Vercel no guarda, no hay marca que comparar y cada pregunta despierta a
   Neon; el servidor lo compensa con `next: 300` (`mark === null` en
   `server/routes/sync.ts`). Nadie probaba ese camino: quitar esa línea no rompía ningún
   test y reabría la fuga justo en el escenario degradado. El test simula la caché que
   falla al guardar, exige `mark: null`, `next >= 300` en pull completo e incremental, y
   comprueba que esa pregunta sí tocó la base de datos (si no, el test no probaría nada).
2. **Suelo explícito de intervalos** (`cloudPolling.test.ts`, nuevo): `idle >= 60`,
   `paused >= 300`, `active >= 20`. Es deliberadamente redundante con los conteos de
   comportamiento; su único valor es que bajar un intervalo obligue a tocar una línea que
   nombra el incidente del 2026-12-30, en vez de ajustar un conteo sin contexto.
3. **Snapshot incremental exacto** (`cloudUsage.test.js`, dos aserciones): el incremental
   debe ser exactamente `{ isFull: false }` y sin `activeListIds`. Cierra la vuelta de
   contadores de cuenta entera por la puerta de la respuesta, no solo por la de la consulta.

Sin cambios de código de producción: solo tests y este documento.

## Riesgos y límites

- **No ejecutado en local.** El clon de experimento no tiene dependencias instaladas y no
  se instaló nada; la prueba es la CI del PR (`npm run test:all` incluye ambos archivos).
  Si la CI no está verde, este experimento no vale nada y se cierra sin fusionar.
- El test de memoria compartida depende de que `cache.set` que lanza baste para que la
  marca sea `null` (vía `keep`/`renewMark` en `server/shared.ts`). Si ese contrato cambia,
  el test debe fallar ruidosamente (`mark` no nulo), no pasar en silencio: así está escrito.
- La guarda no mide bytes de respuesta ni egress de Vercel; eso ya lo cubren el test de
  compresión y el contador de uso mensual del #40.
- El suelo de intervalos es un tripwire, no una demostración: quien quiera bajarlo puede
  editar el test. Su función es forzar la conversación, no impedirla.

## Mutaciones que deben fallar (para auditar a mano)

1. Quitar `...(mark === null && { next: 300 })` de `server/routes/sync.ts` → debe fallar
   el test nuevo de `cloudUsage.test.js`.
2. Poner `idle: 30` o `active: 5` en `POLL_SECONDS` → debe fallar el suelo de
   `cloudPolling.test.ts` (y los conteos de comportamiento).
3. Añadir `counts`/`listTaskCounts` al snapshot incremental → debe fallar la aserción de
   snapshot exacto.
4. Romper `nothingNew` para que siempre consulte → ya fallaba antes (`asked` no vacío);
   este experimento no lo cambia.

## Veredicto

Valor marginal pero real: un camino degradado sin cobertura (sin marca → sin freno) queda
guardado, y el resto es tripwire barato sobre guardas que ya eran buenas. No justifica
ninguna arquitectura nueva ni un script aparte.

## Criterio de cierre

- CI del PR verde (unitarios incluidos) y, si se quiere rigor, las mutaciones 1–3
  comprobadas a mano en la rama.
- Decisión de Eneko o de Claude: fusionar solo los tests (sin este documento, o con él si
  se quiere dejar constancia) o cerrar el PR dejando esta auditoría como evidencia de que
  la guarda equivalente ya existía en su mayor parte.
- En ningún caso fusionar sin CI verde ni tocar `main`/producción desde el experimento.
