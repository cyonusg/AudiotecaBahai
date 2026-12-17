# Audioteca Bahá’í · Operación editorial y técnica

## Verificación local

Desde la raíz del proyecto, con las dependencias del archivo de bloqueo instaladas, ejecutar:

```sh
npm run verify
```

El comando ejecuta la suite de Node en serie. Lee los Markdown con el analizador de Astro, comprueba el esquema y las relaciones editoriales, compila desde una copia temporal limpia y valida los tipos TS generados, el HTML, los recursos, los grafos y el sitemap. La salida incluye una línea «Inventario local» con las rutas reales. Los siguientes ensayos de altas y retiradas ocurren en la copia, que se elimina al terminar. El directorio `dist` de trabajo permanece intacto. En un clon nuevo que contenga **todos** los archivos de esta versión, instalar primero las versiones bloqueadas con `npm ci`. La comprobación actual es local. No hay un flujo de integración continua compatible en el repositorio.

| Señal | Tratamiento |
|---|---|
| Código de salida distinto de cero | Detener la entrega. Corregir el archivo señalado y repetir. Incluye JSON roto, IDs repetidos, relaciones o anclas inválidas, canónicas duplicadas, HTML, tarjetas o portadas sin autorización, fichas aprobadas ausentes y discrepancias del XML |
| Aviso editorial | Completar después de verificar con la fuente. La ausencia de portada, descripción, voz o duración opcional no bloquea por sí sola. Una portada declarada que falta en disco sí es una referencia rota |
| Error temporal de una plataforma | Registrar en la matriz, preservar el destino aprobado y reintentar en otra ventana. Un fallo persistente requiere revisión del enlace y de los derechos |
| Variación de tiempos de carga | Repetir en condiciones comparables y comparar medianas. Conservar la evidencia y distinguir pruebas locales de métricas de usuarios reales |

Las dos últimas señales se revisan aparte. El comando no consulta las plataformas ni usa umbrales de velocidad. Para investigar un fallo se pueden ejecutar `node --test tests/editorial.test.mjs tests/integrity.test.mjs`, `node --test tests/seo.test.mjs` o `node --test tests/outbound.test.mjs`. Una ejecución correcta comprueba la salida local. La revisión de fuentes, permisos y exactitud sigue siendo editorial.

## Alta semanal

1. **Preparar un borrador.** Elegir la carpeta y un nombre nuevo, sin sobrescribir una entrada existente. El siguiente ejemplo es para un libro. Sustituir el nombre y la carpeta según corresponda. La [plantilla](plantillas/registro.md) empieza con la publicación, la tarjeta y la ficha desactivadas.

```sh
archivo=src/content/books/mi-nueva-obra.md
test ! -e "$archivo" && cp docs/plantillas/registro.md "$archivo"
```

| Tipo | Carpeta | Ruta generada |
|---|---|---|
| Libro o compilación | `src/content/books/` | `/books/{id}/` |
| Oración | `src/content/prayers/` | `/oraciones/{id}/` |
| Mensaje | `src/content/mcuj/` | `/mensajes/{fecha}-{id}/` |

Las rutas históricas `/books/6-mashriqul-adhkar/` y `/mensajes/01082014/` se conservan. Los archivos antiguos tienen reglas de compatibilidad. Para un alta nueva declarar el estado y los permisos en el propio Markdown.

2. **Revisar la ficha.** Sustituir todos los marcadores. Usar un ID estable en minúsculas ASCII, cifras y guiones. Cada ID debe ser único dentro de su tipo. Escribir título, descripción propia y sinopsis tras el segundo delimitador. Comprobar autoría, fuente y créditos. Para la portada copiar la imagen autorizada en `src/assets/` y declarar su nombre exacto en `image`. Comprobar idioma y permisos de publicación del texto, imagen, grabación y destinos. Guardar la evidencia de autorización en el registro privado del responsable.
3. **Completar las fuentes.** Incluir `work.source`, `edition.source` o `pdfUrl`. En mensajes se exige `work.date` entre comillas con formato AAAA-MM-DD y la URL institucional real en `work.source` con la misma fecha en el identificador del documento. Usar además `pdfUrl` para el botón de lectura. No deducir la fecha desde el nombre de archivo. Para un libro se distingue `work.approximateYear` de `work.publicationYear`, en años numéricos. La fecha de la grabación se registra por separado.
4. **Comprobar escucha.** Si hay audio confirmado, usar `audio: available` y al menos un destino HTTPS real en `spotifyUrl` o `youtubeUrl`. Se admiten ambos. Una grabación documentada en `recording` también confirma el audio cuando tiene un destino activo. Si solo hay un enlace, la ficha lo conserva con el aviso «Audio sin confirmar» y el libro se presenta como texto. Añadir solo voces comprobadas. Para lectura sin audio, usar `audio: unavailable`, omitir los destinos de audio y comprobar el texto de referencia. Nunca inventar duración, capítulos o enlaces. Si hay duración verificada, escribir segundos enteros positivos en `recording.durationSeconds`, con `recording.id`, `recording.editionId`, `edition.id`, `edition.language` y `edition.workId` enlazados a la obra.
5. **Validar y previsualizar.** Ejecutar `npm run verify` y comprobar que el borrador no se publica. Para revisar su aspecto antes de autorizar, crear una copia local como la siguiente. Ejecutar este bloque desde la raíz.

```sh
vista=$(mktemp -d)
cp -R src public tests docs package.json package-lock.json astro.config.mjs tailwind.config.js tsconfig.json node_modules "$vista/"
printf 'Copia de revisión en %s\\n' "$vista"
cd "$vista"
```

En esa copia únicamente, cambiar el archivo a `status: published`, `catalog: true` y `detail: true`. Si existe `draft: true`, retirarlo en la copia. Ejecutar:

```sh
npm run verify && npm run build && npm run preview -- --host 127.0.0.1
```

Abrir la dirección local que muestre Astro. Revisar portada, introducción, créditos, sinopsis, lectura, enlaces, pestañas y retorno con teclado. Comprobar el HTML sin JavaScript, la URL canónica, el grafo y los XML. Una tarjeta autorizada sin ficha puede usar `catalog: true` y `detail: false`. Cerrar la vista con Ctrl+C y volver a la raíz con `cd -`. Descartar la copia temporal al finalizar la revisión.

6. **Aprobar y compilar.** Tras autorización explícita, trasladar al archivo original únicamente los cambios editoriales revisados y el estado aprobado. Ejecutar `npm run verify` dos veces desde la raíz. Comparar inventarios y revisar avisos. Para inspeccionar el artefacto final, repetir el bloque de copia y compilación sin cambiar el estado. No hace falta editar componentes. La publicación en producción se gestiona aparte.
7. **Retirar o corregir.** Ante un problema de derechos volver a borrador y revisar las rutas afectadas. Las once rutas históricas están protegidas por pruebas. Una baja deliberada de una ruta protegida requiere documentar la decisión y actualizar su expectativa y el plan de redirección o retirada. Comprobar en una salida nueva que no queda en tarjetas, fichas, grafo ni sitemap. El build importa solo portadas de tarjetas autorizadas. La portada se conserva si otra tarjeta pública la utiliza. La verificación busca originales exclusivos por SHA-256 y variantes por nombre en `dist`. Mantener las imágenes privadas fuera de `public/`, que Astro copia íntegramente. Si ya se distribuyó la imagen, revisar también los archivos anteriores y las cachés del alojamiento con autorización.

## Hosting y buscadores

Usar la [matriz de controles](plantillas/controles-externos.csv) para anotar fecha, entorno, evidencia y responsable. Las filas pendientes expresan trabajo sin comprobar. Las consultas externas requieren autorización de operación y un sitio desplegado. No enviar URL ni solicitar indexación durante la revisión.

**En local**, comparar el inventario con `sitemap-index.xml` y sus hijos. En la vista previa comprobar `/`, la ficha piloto, una oración, un mensaje y una ruta inexistente. Una respuesta de la vista previa no determina el estado HTTP que devolverá el hosting. El archivo `404.html` es el contenido de error y queda fuera del índice XML.

**En producción autorizada**, registrar el estado inicial, la cabecera Location y el estado final de cada variante. Para solicitudes GET individuales de solo lectura se pueden usar estos comandos tras asignar una URL pública a la variable `url`:

```sh
curl --silent --show-error --dump-header - --output /dev/null "$url"
curl --silent --show-error --location --max-redirs 5 --output /dev/null --write-out '%{http_code} %{url_effective} %{num_redirects}\\n' "$url"
```

- Revisar HTTPS, HTTP, dominio con y sin www, con y sin barra final y las rutas históricas. Buscar un destino canónico único bajo `https://audiotecabahai.org/`, sin bucles ni cadenas innecesarias. Verificar certificado, código 200, canonical, Content-Type, caché, compresión y X-Robots-Tag. Para una ruta inexistente comprobar 404 real y acceso de regreso. No guardar cookies ni cabeceras privadas.
- Consultar la respuesta efectiva de `/robots.txt`, las reglas del CDN y el cortafuegos. Valorar búsqueda, recuperación solicitada y entrenamiento por separado según la matriz privada `11-matriz-rastreadores-ia.csv`. La ausencia de archivo en el repositorio no determina la configuración del servidor. Contrastar el acceso con la [guía de robots de Google](https://developers.google.com/search/docs/crawling-indexing/robots/intro?hl=es). Revisar que el índice XML y cada hijo sean accesibles, estén al día y excluyan borradores, 404 y redirecciones.
- En la propiedad correcta de Search Console, consultar [inspección de URL](https://support.google.com/webmasters/answer/9012289?hl=es), canónica elegida, cobertura, motivos de exclusión e [informe de sitemaps](https://support.google.com/webmasters/answer/7451001?hl=es). Revisar por separado [Bing Webmaster Tools](https://www.bing.com/webmasters/help/url-inspection-55a30305). Comparar los informes existentes por fecha, país y URL canónica. Registrar accesos faltantes como pendientes. Un HTTP 200 no acredita indexación.
- **RSS e IndexNow.** Hay enlaces a servicios externos y no se identificó un feed propio ni archivos de audio autorizados para sindicación. Mantener RSS en espera hasta contar con una fuente estable y permisos. El [protocolo IndexNow](https://www.indexnow.org/documentation) se reconsiderará si existe un flujo autorizado de publicación con control del dominio y confirmación de cambios desplegados. No se genera clave, feed ni envío. Tampoco se habilitan archivos llms, nuevos rastreadores ni integraciones externas.

## Medición opcional de clics

La función `outboundClick` de [src/lib/outbound.mjs](../src/lib/outbound.mjs) define el formato y permanece desconectada del sitio. No hay escuchador, almacenamiento, proveedor ni envío. Un despliegue de esta versión no activa medición.

Una futura integración requiere aprobación documentada, configuración explícita, consentimiento vigente y un mapa privado de ID editorial a código opaco del recurso. Los códigos jamás identificarán visitantes. Solo cuando los tres indicadores `approved`, `enabled` y `consent` valen `true`, se acepta un código de la forma `r` seguido de seis cifras y un destino de la lista permitida. Ante revocación o ausencia de un dato, descartar el evento. Contar una sola activación del enlace por ratón o teclado, sin interferir con la navegación.

| Campo | Valor permitido |
|---|---|
| event | `outbound_click` |
| resource_id | Código de recurso asignado, sin título, slug ni identidad personal |
| destination | `spotify`, `youtube`, `pdf` o `texto` |

Excluir texto religioso, URL, consultas, parámetros, origen de navegación, identificadores de usuario y datos personales. Revisar la recogida automática y los registros del proveedor antes de proponer cualquier transporte. Un clic saliente solo acredita una activación del enlace. Registrar las escuchas en filas independientes cuando las plataformas aporten datos autorizados.

## Cierre mensual

1. Copiar [panel-ia.csv](plantillas/panel-ia.csv) y [seguimiento-mensual.csv](plantillas/seguimiento-mensual.csv) a un espacio privado del mes. Mantener las plantillas limpias. Usar fecha de corte, país real, idioma, modalidad y modelo. El documento privado `12-benchmark-visibilidad-ia.csv` aporta 14 consultas prioritarias por cinco modalidades, 70 observaciones planificadas. La revisión ampliada contempla 56 consultas por ocho plataformas. Se excluyen las tres observaciones de búsqueda web que no son respuestas de IA.
2. Seguir el método del documento privado `13-herramientas-monitorizacion.md`. Usar conversaciones limpias, mantener la pregunta original y evitar proporcionar el dominio como pista. Guardar evidencia privada sin información personal. Repetir una submuestra y registrar la repetición aparte. Separar interfaces, modos y mercados.
3. Asignar a cada observación un único estado entre `pendiente`, `valida`, `sin_respuesta_generativa` y `no_disponible`. Solo en una respuesta válida usar 1 o 0 por mención correcta de marca y por cita con enlace verificable al dominio. Son indicadores independientes. Registrar la URL citada y exactitud por separado. La suma de los cuatro estados debe coincidir con las observaciones planificadas.
4. Resumir por fuente y modalidad. Tasa de mención = respuestas con mención / válidas. Tasa de cita = respuestas con cita / válidas. Para Overviews, activación = válidas / (válidas + sin respuesta generativa). Contar cada URL citada distinta una vez por corte. Si el denominador es cero, dejar el resultado vacío.
5. Registrar impresiones y clics de cada buscador desde su propio informe. CTR = clics de búsqueda / impresiones. Cobertura = canónicas elegibles indexadas / canónicas elegibles, por motor. Mantener aparte las impresiones generativas y las citas agregadas del proveedor. No sumar paneles, consolas ni periodos solapados. Celda vacía significa que no hay medición. Reservar cero para un valor comprobado.
6. Revisar mensualmente enlaces, derechos, errores, datos de campo disponibles y cambios editoriales. Priorizar incidencias con evidencia, responsable y fecha de revisión. Las posibles colaboraciones bibliográficas necesitan permiso de contacto y evaluación editorial. No enviar mensajes ni comprar enlaces.
