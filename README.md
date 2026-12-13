# macterm

Terminal nativa para macOS construida con **Electron + xterm.js + node-pty**.

## Características

- **Pestañas**: ⌘T nueva, ⌘1–9 cambiar.
- **Paneles divididos**: ⌘D divide vertical (lado a lado), ⌘⇧D divide horizontal (arriba/abajo); ⌘W cierra el panel activo.
- **Cierre automático**: al salir del shell (`exit`) se cierra ese panel; al cerrar la última pestaña se cierra la ventana y la app (configurable en Ajustes).
- **Temas**: 8 incluidos (macterm oscuro/claro, Dracula, Nord, Tokyo Night, Gruvbox, Solarized oscuro/claro).
- **Personalización**: familia y tamaño de fuente (⌘+ / ⌘− / ⌘0, o desde Ajustes con ⌘,), opacidad del fondo (10–100 %) con desenfoque opcional, y opción de usar Option como Meta (⌥ = ESC) para poder escribir caracteres compuestos como \| @ # con teclados que los requieren.
- **Copiar al seleccionar**: copia la selección al portapapeles automáticamente (activable).
- **Detalles**: título de pestaña según el título del shell, enlaces clicables (⌘+click los abre en el navegador por defecto), scrollback de 10 000 líneas, ⌘K limpia la pantalla.
- Los ajustes se guardan en `localStorage`.

## Empaquetar como .app

```bash
npm run package
```

Genera `dist/macterm-darwin-arm64/macterm.app` (icono incluido). Ábrela con doble clic
o con `open dist/macterm-darwin-arm64/macterm.app`.

El icono se genera con `npx electron scripts/make-icon.js` (renderiza el diseño y lo
guarda en `assets/icon-1024.png`); `assets/icon.icns` ya está incluido en el repo.

> Nota: la app no está firmada ni notarizada, así que Gatekeeper puede pedir
> confirmación la primera vez (clic derecho → Abrir, o Ajustes de Privacidad y Seguridad).

## Requisitos

- macOS con Homebrew
- Node (probado con Node 26 y Electron 45)

## Ejecutar

```bash
npm install
npm run rebuild   # recompila node-pty contra el ABI de Electron
npm start
```

> Nota: con npm 11+ los scripts de instalación de `node-pty` están bloqueados por
> defecto. Si `npm install` lo indica, ejecuta `npm install-scripts approve node-pty`
> y luego `npm rebuild node-pty`.
