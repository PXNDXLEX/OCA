# Ocarina Studio 12H

Aplicación de escritorio para crear, visualizar, escuchar y practicar partituras de **Ocarina de 12 huecos (Alto C, rango La4 – Fa6)**.

## Ejecutable para Windows (`.exe`)

Una vez compilado, puedes ejecutar la aplicación directamente haciendo doble clic en:

- `release/OcarinaStudio12H.exe` (ejecutable portable todo-en-uno)
- También disponible descomprimido en `release/win-unpacked/Ocarina Studio 12H.exe`

## Funcionalidades principales

1. **Partituras visuales de 12 huecos**:
   - Alterna entre **Huecos + Notas**, **Solo Huecos** o **Solo Solfeo (`Do Re Mi Fa Sol La Si`)** / cifrado americano (`C D E`).
   - Haz clic con el mouse en cualquier digitación para escuchar su tono real y compararlo con tu ocarina.
2. **Deshabilitar digitaciones problemáticas**:
   - En la pestaña **Mi Ocarina 12H**, marca cualquier nota que no suene bien en tu instrumento (o usa perfiles rápidos como *Ocarina económica*).
   - El editor detecta automáticamente notas deshabilitadas y ofrece **Auto-ajustar (transponer)** la canción para que puedas tocarla completa.
3. **Tres formas de crear partituras**:
   - **Escribir notas manualmente**: reconoce `do re mi fa sol la si` (incluyendo variantes como `so`, `me`, sostenidos `#`, bemoles `b`, octavas `do6` / `la4`, duraciones `sol:2` / `re:0.5`, pausas `-` y compases `|`).
   - **Subir canción MP3 / WAV**: separa automáticamente los instrumentos y capas sonoras (**Voz / Melodía Principal**, **Instrumentos Agudos**, **Acompañamiento Armónico**, **Línea de Bajo**), filtra la percusión, te permite escuchar cada pista en ocarina y elegir cuál(es) combinar en la partitura final.
   - **Desde enlace de YouTube**: pega un link de YouTube; la app escucha el audio directamente en memoria (**sin guardar ningún video en tu PC**), separa las capas instrumentales para que elijas las que quieras y guarda únicamente la partitura en SQLite.
4. **Modo Práctica con Micrófono y Tiempos**:
   - **Con Tiempos (Ritmo)**: cuenta regresiva de 4 tiempos, metrónomo y evaluación en tiempo real.
   - **Esperar Nota (Paso a paso)**: espera a que toques la nota afinada en el micrófono antes de avanzar.
   - Incluye afinador visual en vivo (cents) e historial de puntuación.
5. **Base de datos SQLite local + Modo Oscuro y Claro**:
   - Todas tus canciones, configuraciones, digitaciones bloqueadas e historial de práctica se guardan automáticamente en SQLite (`%APPDATA%\ocarina-studio-12h\ocarina_studio.db`).

## Compilación automática en GitHub Actions (`.exe` + `.apk`)

El flujo [`.github/workflows/build.yml`](.github/workflows/build.yml) compila automáticamente en cada `push` a `main` (o manualmente desde la pestaña **Actions → Run workflow**):

- **Windows Portable (`.exe`):** genera y adjunta el artefacto `OcarinaStudio12H-Windows-EXE` (`OcarinaStudio12H.exe`), descargando `yt-dlp.exe` automáticamente durante la compilación.
- **Android (`.apk`):** genera y adjunta el artefacto `OcarinaStudio12H-Android-APK` (`OcarinaStudio12H-Android.apk`) usando Capacitor (incluye partituras 12H, ocarina virtual, modo práctica con micrófono, subir MP3/WAV y búsqueda en las 4 bibliotecas MIDI online; la pestaña de YouTube queda exclusiva de Windows).

Ningún `.exe`, `.apk` ni binario pesado se sube al repositorio (excluidos en `.gitignore`).

## Comandos de desarrollo

```bash
npm install
npm run start        # Compila y abre la app en Electron (Windows)
npm run package:win  # Genera release/OcarinaStudio12H.exe localmente
npm run cap:sync     # Sincroniza la web compilada con el proyecto Android
```

