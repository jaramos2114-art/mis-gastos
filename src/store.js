// Guarda todo en un archivo JSON dentro de la carpeta de datos de la app.
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  settings: { email: '', passwordEnc: '', since: '', autoSyncMinutes: 30, lastSync: null },
  transactions: [],
  ignoredIds: [],
  merchantCategories: {},
  budgets: {},
  alertsSent: {},
};

class Store {
  constructor(dir) {
    this.file = path.join(dir, 'datos.json');
    fs.mkdirSync(dir, { recursive: true });
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.data = { ...structuredClone(DEFAULTS), ...raw, settings: { ...DEFAULTS.settings, ...raw.settings } };
    } catch {
      this.data = structuredClone(DEFAULTS);
    }
  }

  save() {
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Store };
