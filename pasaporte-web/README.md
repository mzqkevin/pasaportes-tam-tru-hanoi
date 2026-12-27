# Pasaportes → XML del portal de tạm trú (Hanoi)

Aplicación web **estática** (sin servidor ni build): hace OCR de pasaportes en el propio navegador con Tesseract.js, valida la MRZ (dígitos de control ICAO 9303) y genera el `template.xml` oficial para subir a `tbltkbtt.bocongan.gov.vn`.

## Publicar en Cloudflare Pages
1. Sube **esta carpeta completa** a Cloudflare Pages:
   - *Direct Upload*: arrastra la carpeta `pasaporte-web` (o súbela a tu repositorio Git y conecta el repo).
   - *Build command*: **ninguno** (dejar vacío).
   - *Build output directory*: **`/`** (raíz).
2. No hace falta Node, npm ni variables de entorno. Todo (incluidos los archivos WASM y el modelo de inglés) está incluido en `vendor/`, así que funciona aunque el CDN de Tesseract falle.

## Uso
1. Arrastra una o varias fotos de pasaporte (JPG/PNG/WebP). El OCR tarda unos segundos la primera vez (descarga ~10 MB del motor desde tu propio sitio y lo cachea el navegador).
2. Revisa los datos extraídos y completa **nº de habitación** y **fecha de visa / estancia permitida** (`thoi_han_tam_tru`) a mano. El **motivo de visita = Turismo** y el **checkout = hoy + 24 días** vienen por defecto (configurables arriba).
3. Pulsa **Descargar template.xml** y súbelo en el portal: *Quản lý NNN đang tạm trú → Upload file → File XML*.
4. Si el pasaporte ya estaba en el portal, la página lo marca como duplicado y lo omite del XML por defecto (para no crear registros duplicados). Para cambiar la fecha de salida de un huésped existente, edita su registro en el portal y después pulsa **Marcar como registrados** aquí.
5. **Descargar autofill.json** genera el JSON para pegar en el botón *AutoFill* del formulario manual.

## Notas
- Las fotos y los datos de pasaporte **nunca salen del navegador**; solo se guardan en localStorage: la lista de pasaportes ya registrados (`portal_known_passports.json`), los ajustes por defecto y la habitación/visa recordadas por pasaporte. La lista de huéspedes de la sesión no se persiste al recargar.
- El XML oficial de **extranjeros** (`Danh_Sach_Mau.xml`) no tiene campo de motivo de visita. El código `1 = Du lịch (Turismo)` (`<ly_do_luu_tru>`) existe solo en el XML de ciudadanos vietnamitas. Para no romper la importación, el motivo queda anotado en un comentario inocuo del XML y en `autofill.json` (`purposeOfVisit`, `lyDoLuuTru: 1`).

## Archivos
- `index.html`, `styles.css`, `app.js` — interfaz y lógica (OCR, MRZ, XML, JSON).
- `vendor/` — Tesseract.js 5.1.1, motor WASM (SIMD y no-SIMD) y `eng.traineddata.gz`.
- `_headers` — cabeceras de caché/seguridad para Cloudflare Pages.
