// Genera assets/icon-1024.png renderizando el diseño del icono con Electron.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  html, body { margin: 0; width: 100%; height: 100%; background: transparent; overflow: hidden; }
  .icon {
    position: absolute; inset: 100px;
    border-radius: 190px;
    background: #11111b;
    display: flex; align-items: center; justify-content: center;
  }
  .dots { position: absolute; top: 82px; left: 92px; display: flex; gap: 24px; }
  .dot { width: 28px; height: 28px; border-radius: 50%; background: #cdd6f4; }
  .body {
    display: flex; align-items: center; gap: 24px;
    font-family: Menlo, monospace; font-size: 300px; line-height: 1;
    color: #cdd6f4;
  }
  .cursor { width: 150px; height: 300px; border-radius: 10px; background: #cdd6f4; }
</style>
</head>
<body>
  <div class="icon">
    <div class="dots"><div class="dot"></div><div class="dot"></div><div class="dot"></div></div>
    <div class="body"><span>&gt;</span><div class="cursor"></div></div>
  </div>
</body>
</html>`;

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1024,
    height: 1024,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true },
  });

  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(HTML));
  await new Promise((r) => setTimeout(r, 1200)); // deja pintar la fuente Menlo

  const image = await win.webContents.capturePage();
  const size = image.getSize();
  const bmp = image.toBitmap();
  let opaque = 0;
  for (let i = 3; i < bmp.length; i += 4) if (bmp[i] > 0) opaque++;
  console.log('Captura:', JSON.stringify(size), '· píxeles con alfa:', opaque);

  if (size.width === 1024 && opaque > 1000) {
    const out = path.join(__dirname, '..', 'assets');
    fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, 'icon-1024.png'), image.toPNG());
    console.log('Guardado assets/icon-1024.png');
  } else {
    console.log('Captura vacía, no se guarda');
    app.exit(1);
    return;
  }
  app.quit();
});
