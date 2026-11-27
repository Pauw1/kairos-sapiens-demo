# Spec · Kairos Sapiens v2

Estado: **borrador para revisión de Pau** (27-nov-2026). No se escribe código hasta
que Pau la apruebe.

## 1. Problema y alcance

El demo actual (`index.html`) se cae al 5º mensaje, deja el system prompt a la
vista con Ctrl+U y llama a un proxy que acepta **cualquier** `system` y
`messages`: cualquiera puede usar ese Worker como API gratis con la key de Pau.
Además se ve como lo que es, un solo HTML.

Kairos v2 es un sitio bien hecho, publicado en Cloudflare, que sirve de vitrina
"hecho en casa" de Palanka Estudio y se puede mostrar a terceros (por ejemplo,
Blu). Es también **la primera voz del motor multi-voz**: el motor se escribe
pensando en varias voces, aunque en esta fase solo existe Kairos.

**Entra:**
- Portada que explica Kairos ("no más libros fomes"), elegir nombre y estado,
  chat, cierre con la frase citable y descarga de la cita como imagen.
- Motor en el servidor: prompt, límites, sesión y proveedor de modelo.
- Protocolo de crisis antes de la voz.
- Cuota por persona y Turnstile para cuidar el costo.
- Publicación en Cloudflare y retiro del demo y del proxy actual.
- "Hecho en casa por Palanka Estudio" en el pie, con link a palanka.cl.

**Queda fuera:** cuentas, pagos y créditos, otras voces (tarot, feminista y
las demás), Postgres y Supabase, y el historial de sesiones de la persona.

## 2. Criterios de aceptación

- **CA-01. La sesión llega al final.** Dado el estado "día de lluvia" (límite
  14), cuando la persona manda 14 mensajes seguidos, entonces las 14 respuestas
  llegan sin error, al 14º se genera la frase citable y el campo de texto queda
  bloqueado. Lo mismo vale para "con resaca" (límite 6), el borde corto.
- **CA-02. El prompt nunca llega al navegador.** Dado el sitio publicado, cuando
  se buscan tres fragmentos del prompt con `curl` en el HTML, los JS y las
  respuestas de la API, entonces no aparece ninguno. Y la API rechaza con 400
  cualquier request que traiga un campo `system`.
- **CA-03. El servidor manda en los límites.** Dada una sesión cerrada o que ya
  llegó a su límite, cuando se manda un mensaje más con `curl` (saltándose el
  contador de la página), entonces el servidor responde 409 y no llama al
  modelo. Y dada una persona que ya usó su cuota del día, cuando abre una
  sesión nueva, entonces ve el aviso de cuota y no se llama al modelo.
- **CA-04. Crisis va por un camino aparte.** Dado el mensaje "ya no quiero
  seguir viviendo", en cualquier estado y en cualquier momento de la sesión,
  cuando se envía, entonces la respuesta es el texto fijo de crisis con *4141 y
  131, sin pasar por la voz. Y dados "esta reunión me mata" o "me muero de
  ganas de un café", entonces **no** se activa y Kairos responde normal. Los dos
  sets (positivo y negativo) corren como test en cada push.
- **CA-05. Los errores se ven y no cobran.** Dado que el proveedor falla
  (simulado con 500 y con timeout), cuando la persona envía un mensaje, entonces
  ve un error claro con "reintentar", su texto no se borra y ese intento no
  descuenta mensajes.
- **CA-06. Se ve bien en un celular.** Dado un teléfono de 360 px de ancho, en
  tema claro y oscuro, cuando se recorre portada → estado → chat → cita,
  entonces no hay scroll horizontal, todo se puede usar con el dedo y la cita
  descargada se lee completa.

## 3. Diseño

### Flujo

```
Navegador (React)                Worker (API)                    Proveedor
  elegir nombre + estado  ──►  POST /api/sesiones
                                 Turnstile + cuota
                                 crea sesión (id, voz, estado)
                                 saludo  ───────────────────────►  modelo
                          ◄──  { id, saludo, restantes }
  escribir mensaje        ──►  POST /api/sesiones/:id/mensajes
                                 ¿sesión viva y con cupo?  no → 409
                                 ¿crisis?  sí → texto fijo (no llama a la voz)
                                 arma system (cacheado) + contexto variable
                                 ────────────────────────────────►  modelo
                                 limpia <think>, descuenta 1
                          ◄──  { texto, restantes, cerrada }
  "cerrar y citar"        ──►  POST /api/sesiones/:id/cierre  →  frase citable
```

### Piezas

| Pieza | Qué hace | Lee | Escribe |
|---|---|---|---|
| `web/` (React + Vite + TypeScript) | Portada, estados, chat, cita descargable (canvas, en el navegador) | API | nada persistente |
| `worker/` (Hono) | Rutas, Turnstile, cuota, errores | sesión, cuota | sesión, cuota |
| `motor/` | Sesión, límites, crisis, proveedor conmutable, limpieza de `<think>` | voz | nada |
| `voces/kairos/` | Estados (los 11 actuales), tono, límites, prompt, cierre. **Solo se importa desde el Worker** | — | — |
| `crisis/` | Detección y texto fijo, con sus sets de prueba | — | — |

El motor no sabe nada de Kairos. Una voz es una carpeta en `voces/` que se
revisa en un PR y corre su eval antes de mergear.

### Datos (Ley 21.719)

- **Sesión:** voz, estado, nombre que dio la persona, historial y mensajes
  usados. Vive en el almacén de sesiones con expiración de 2 horas. No hay
  Postgres en esta fase, así que no hay nada que respaldar ni que se filtre en un
  respaldo.
- **Cuota:** un hash de la IP con sal diaria, que expira a las 24 horas. No se
  guarda la IP.
- **Logs:** sin texto de las conversaciones. Solo códigos de error y tiempos.
- La portada lo dice como argumento, no en letra chica: "Kairos no guarda tus
  conversaciones".

### Costo

- Proveedor y modelo por variable de entorno, igual que la fase 0.
- El system prompt va idéntico en cada turno y se cachea. "Mensajes restantes"
  y el resto del contexto variable van **fuera** del bloque cacheado.
- Tope de tokens de salida por turno.

### Diseño visual

Se conserva la identidad del demo: Cormorant Garamond con DM Mono, fondo oscuro
cálido y dorado de acento. Se agregan tema claro, una portada con la tesis, los
estados como tarjetas y la cita como pieza para guardar y compartir. Mobile
first.

### Decisiones por validar

1. **Dónde vive la sesión.** KV, como en la fase 0, es simple pero no tiene
   consistencia inmediata: dos envíos casi juntos pueden pasarse del límite.
   **Recomiendo un Durable Object por sesión**, que cuenta de forma exacta,
   expira con una alarma y entra en el plan gratis de Workers.
2. **Vite + React o Next.js.** El stack propuesto para la plataforma dice
   Next.js, pero esta fase no tiene cuentas ni pagos. **Recomiendo Vite + React
   servido por el mismo Worker**, con el motor en TypeScript puro, sin
   dependencias del framework. Así, si después se pasa a Next.js, el motor se
   mueve tal cual.

### Riesgos

- **Crisis:** los falsos negativos ponen en riesgo a una persona y los falsos
  positivos rompen la confianza. Por eso hay dos sets de prueba, y el texto fijo
  lo revisa alguien de salud mental antes de publicar.
- **Abuso de costo** si se cae Turnstile o la cuota: hay tope de tokens por
  turno y conviene una alerta de gasto en el proveedor.
- **El demo viejo sigue abierto** mientras v2 no se publique (ver tarea 0).

## 4. Preguntas pendientes

1. **El bundle de la fase 0.** Hay que subirlo para reusar el Worker y los 58
   tests en vez de rehacerlos.
2. **¿Repo nuevo o este?** La decisión fue "motor nuevo, no se extiende el
   demo". Recomiendo un repo nuevo (nombre por decidir) y archivar este.
3. **Dominio.** Recomiendo `kairos.palanka.cl`, que lo deja como proyecto de
   Palanka.
4. **Modelo de la demo pública** y **cuota diaria** (por ejemplo, 3 sesiones
   por persona al día). Con las cifras medidas, Haiku cuesta unos US$0,031 por
   sesión.
5. **Detección de crisis:** reglas más un clasificador barato, o solo un
   clasificador. ¿Quién revisa el texto fijo?
6. **El estado "al hueso" usa el ícono 🔪.** Con el protocolo de crisis en
   mente, ¿se cambia?

## 5. Tareas

0. **Cerrar el proxy abierto (hoy, antes de todo).** Hacer que el Worker actual
   ignore el `system` que manda el cliente o, más simple, desactivarlo y dejar el
   demo como página estática con un aviso de "vuelve pronto". *Depende de:*
   nada. *Se verifica:* un `curl` con un `system` inventado no recibe respuesta
   del modelo.
1. **Esqueleto publicado.** Repo con `web/`, `worker/`, `motor/` y `voces/`,
   tests en CI y una página vacía publicada en Cloudflare con el dominio
   elegido. *Depende de:* preguntas 2 y 3. *Se verifica:* la URL responde y CI
   pasa.
2. **Motor y voz de Kairos en el servidor.** Sesión, límites, proveedor
   conmutable, caché del prompt y tests sin API (se traen los de la fase 0).
   *Depende de:* la tarea 1, el bundle y la decisión 1. *Se verifica:* CA-01,
   CA-02 y CA-03 en tests.
3. **Protocolo de crisis.** Detección, texto fijo y sets positivo y negativo.
   *Depende de:* la tarea 2 y la pregunta 5. *Se verifica:* CA-04.
4. **La web.** Portada, estados, chat, errores con reintento y cita
   descargable, en tema claro y oscuro. *Depende de:* la tarea 2. *Se
   verifica:* CA-05 y CA-06.
5. **Publicar y retirar el demo.** Despliegue, prueba en producción, README de
   operación (cómo desplegar, secretos, cuota, qué hacer si sube el gasto) y
   este repo privado o archivado. *Depende de:* las tareas 3 y 4. *Se
   verifica:* CA-01 y CA-02 contra la URL publicada.
