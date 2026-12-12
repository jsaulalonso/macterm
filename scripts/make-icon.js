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
    background:
      radial-gradient(120% 100% at 20% 0%, rgba(137,180,250,.28), transparent 55%),
      linear-gradient(160deg, #232338 0%, #11111b 62%, #0a0a11 100%);
    box-shadow: inset 0 3px 0 rgba(255,255,255,.14), inset 0 -3px 0 rgba(0,0,0,.55);
    display: flex; align-items: center; justify-content: center;
  }
  .window {
    width: 560px; height: 380px;
    border-radius: 28px;
    background: rgba(255,255,255,.055);
    border: 1.5px solid rgba(255,255,255,.14);
    box-shadow: 0 34px 70px rgba(0,0,0,.45), inset 0 1px 0 rgba(255,255,255,.10);
    padding: 28px 32px;
    display: flex; flex-direction: column;
  }
  .dots { display: flex; gap: 15px; }
  .dot { width: 21px; height: 21px; border-radius: 50%; }
  .red { background: #f38ba8; } .yellow { background: #f9e2af; } .green { background: #a6e3a1; }
  .body {
    flex: 1; display: flex; align-items: center; padding-left: 12px;
    font-family: Menlo, monospace; font-size: 148px; line-height: 1;
    color: #cdd6f4;
  }
  .chev { color: #a6e3a1; font-weight: bold; }
  .cursor {
    width: 72px; height: 146px; margin-left: 26px;
    background: linear-gradient(180deg, #89b4fa, #74a8f7);
    border-radius: 8px; box-shadow: 0 0 26px rgba(137,180,250,.55);
  }
</style>
</head>
<body>
  <div class="icon">
    <div class="window">
      <div class="dots"><div class="dot red"></div><div class="dot yellow"></div><div class="dot green"></div></div>
      <div class="body"><span class="chev">&gt;</span><div class="cursor"></div></div>
    </div>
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
