<p align="center">
  <img src="assets/icon-1024.png" width="112" alt="Icono de macterm" />
</p>

<h1 align="center">macterm</h1>

<p align="center">
  Una terminal nativa para macOS construida con Electron, xterm.js y node-pty.
</p>

<p align="center">
  <img alt="macOS" src="https://img.shields.io/badge/platform-macOS-black?logo=apple&logoColor=white" />
  <img alt="Electron 45" src="https://img.shields.io/badge/Electron-45-47848F?logo=electron&logoColor=white" />
  <img alt="Node >= 20" src="https://img.shields.io/badge/Node-%3E%3D20-339933?logo=node.js&logoColor=white" />
  <img alt="License ISC" src="https://img.shields.io/badge/license-ISC-blue" />
</p>

## ¿Por qué macterm?

macterm está pensada para quien quiere una terminal de macOS con pestañas, paneles
divididos, búsqueda y temas, sin renunciar a las cosas que hacen útil una terminal:
enlaces clicables, portapapeles, `⌥` como Meta, control de flujo para salidas grandes
y un renderer WebGL cuando está disponible.

## Características

### Terminal

- xterm.js con renderer WebGL (con fallback automático si no está disponible).
- Control de flujo entre el PTY y el renderer para que `yes`, `cat` de archivos
  enormes o logs intensos no bloqueen la interfaz.
- Scrollback de 10 000 líneas, selección, copiar al seleccionar y enlaces
  clicables (`⌘` + clic abre en el navegador por defecto).
- Menú contextual con copiar, pegar, seleccionar todo, abrir enlace, limpiar y
  acciones de pestañas/paneles.

### Ventanas, pestañas y paneles

- Varias ventanas (`⌘N`) con ajustes compartidos.
- Pestañas (`⌘T`, `⌘1`–`⌘9`) que se pueden **arrastrar para reordenar**,
  **renombrar** y desplazar con la rueda cuando hay muchas.
- Paneles divididos: `⌘D` a la derecha y `⌘⇧D` abajo.
- Navegación entre paneles con `⌘⌥←/→/↑/↓` y **zoom** del panel activo con `⌘⇧Enter`.
- Al salir del shell se cierra el panel; al cerrar la última pestaña se puede
  cerrar la ventana o salir de la app (configurable en Ajustes).

### Apariencia

- 8 temas incluidos: macterm oscuro/claro, Dracula, Nord, Tokyo Night,
  Gruvbox y Solarized oscuro/claro.
- Familia y tamaño de fuente, opacidad del fondo con desenfoque y opción de
  usar `⌥` como Meta para escribir caracteres compuestos como `|`, `@` o `#`.
- La barra de pestañas comparte el fondo de la terminal; el panel de ajustes y el
  buscador se mantienen opacos para que siempre sean legibles.

### Búsqueda y ajustes

- Búsqueda en la terminal con `⌘F`, siguiente/anterior con `⌘G` / `⌘⇧G`.
- Los ajustes se guardan en `settings.json` dentro de
  `app.getPath('userData')` y se sincronizan en vivo entre ventanas.

## Atajos de teclado

| Acción | Atajo |
| --- | --- |
| Nueva ventana | `⌘N` |
| Nueva pestaña | `⌘T` |
| Cerrar pestaña o panel | `⌘W` |
| Cerrar ventana | `⌘⇧W` |
| Ir a la pestaña 1–9 | `⌘1` … `⌘9` |
| Renombrar pestaña | `⌘⇧R` |
| Dividir a la derecha | `⌘D` |
| Dividir abajo | `⌘⇧D` |
| Enfocar panel izquierda/derecha/arriba/abajo | `⌘⌥←/→/↑/↓` |
| Zoom del panel activo | `⌘⇧Enter` |
| Buscar | `⌘F` |
| Siguiente / anterior resultado | `⌘G` / `⌘⇧G` |
| Limpiar terminal | `⌘K` |
| Aumentar / reducir / restablecer fuente | `⌘=` (`⌘+`) / `⌘−` / `⌘0` |
| Ajustes | `⌘,` |

## Instalación

### Requisitos

- macOS
- Node.js 20 o superior
- npm

### Ejecutar en desarrollo

Desde la raíz del proyecto:

```bash
npm install
npm run rebuild   # recompila node-pty contra el ABI de Electron
npm start
```

> **Nota:** con npm 11+ los scripts de instalación de `node-pty` están bloqueados
> por defecto. Si `npm install` lo indica, ejecuta
> `npm install-scripts approve node-pty` y luego `npm rebuild node-pty`.

### Empaquetar como app

```bash
npm run package
```

Genera `dist/mac-arm64/macterm.app` con `electron-builder` (asar activado y
`node-pty` desempaquetado) y le aplica una firma ad-hoc.

Ábrela con doble clic o con:

```bash
open dist/mac-arm64/macterm.app
```

> La app no está firmada ni notarizada, así que Gatekeeper puede pedir
> confirmación la primera vez (clic derecho → Abrir, o Ajustes de Privacidad y
> Seguridad).

## Tests

```bash
npm test   # node --test test/
```

La lógica pura (árbol de paneles y validación de ajustes) vive en
`renderer/core.js` y se prueba sin necesidad de Electron.

## Arquitectura

```text
main.js                 Proceso principal: ventanas, menús, PTYs y ajustes
preload.js              Puente seguro (contextBridge) hacia el renderer
renderer/
  app.js                Punto de entrada del renderer
  state.js              Estado compartido y referencias al DOM
  theme.js              Temas, fuentes y apariencia de la ventana
  terminal.js           Creación de panes xterm, fit y flujo de datos del PTY
  workspace.js          Pestañas, árbol de paneles, splits, zoom y navegación
  settings.js           Persistencia de ajustes y panel de configuración
  find.js               Buscador de la terminal
  menu.js               Acciones del menú nativo y menú contextual
  core.js               Lógica pura (layout y sanitización de ajustes)
test/
  core.test.js          Tests de la lógica pura
```

El renderer usa módulos ES; `main.js` y `preload.js` usan CommonJS.

## Ajustes

Se guardan en:

```text
~/Library/Application Support/macterm/settings.json
```

El proceso principal es el dueño del archivo y comparte los cambios entre todas
las ventanas abiertas.

## Solución de problemas

- **La app no arranca y ya hay otra instancia abierta:** macterm usa una sola
  instancia por directorio de usuario. Al abrir otra copia se enfoca la ventana
  existente; cierra la instancia anterior si quieres ejecutar la nueva build.
- **`node-pty` falla al cargar:** vuelve a ejecutar `npm run rebuild` después de
  cambiar de versión de Electron.
- **Gatekeeper bloquea la app empaquetada:** ábrela con clic derecho → Abrir, o
  revisa Ajustes de Privacidad y Seguridad.

## Limitaciones conocidas

- Pensada y empaquetada para macOS (arm64).
- Sin firma de desarrollador ni notarización.
- No restaura pestañas ni directorios de trabajo al reiniciar.
- Sin actualizaciones automáticas.

## Licencia

ISC.
