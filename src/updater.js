// Actualizaciones automáticas desde GitHub Releases.
// Busca al abrir y cada 4 horas; descarga en segundo plano y pregunta antes de reiniciar.
const { app, dialog } = require('electron');

function setupUpdates(getWindow, onStatus) {
  if (!app.isPackaged || process.env.MIS_GASTOS_KEEP_USERDATA) return;
  let autoUpdater;
  try {
    ({ autoUpdater } = require('electron-updater'));
  } catch {
    return;
  }
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('update-available', (info) => onStatus(`Descargando la versión ${info.version}…`));
  autoUpdater.on('update-not-available', () => onStatus(''));
  autoUpdater.on('error', () => onStatus(''));
  autoUpdater.on('update-downloaded', async (info) => {
    onStatus(`Versión ${info.version} lista para instalar`);
    const win = getWindow();
    const { response } = await dialog.showMessageBox(win, {
      type: 'info',
      title: 'Actualización lista',
      message: `Hay una nueva versión de Mis Gastos (${info.version}).`,
      detail: 'Tus datos se conservan. Si eliges "Más tarde", se instalará sola cuando cierres la app.',
      buttons: ['Reiniciar y actualizar', 'Más tarde'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) setImmediate(() => autoUpdater.quitAndInstall(true, true));
  });

  const check = () => autoUpdater.checkForUpdates().catch(() => {});
  setTimeout(check, 8000);
  setInterval(check, 4 * 60 * 60 * 1000);
}

module.exports = { setupUpdates };
