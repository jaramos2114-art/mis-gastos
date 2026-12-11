// Descarga las alertas de BAC desde Gmail por IMAP (solo lectura).
const { ImapFlow } = require('imapflow');
const { simpleParser } = require('mailparser');
const { parseBacEmail } = require('./parser');

const SENDER = 'baccredomatic.com';

function gmailDate(d) {
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

/**
 * @param {object} o
 * @param {string} o.email
 * @param {string} o.password  contraseña de aplicación de Google
 * @param {Date}   o.since
 * @param {Set<string>} o.knownIds  Message-IDs ya importados
 * @param {(msg:string)=>void} [o.onProgress]
 */
async function fetchBacMovements({ email, password, since, knownIds, onProgress = () => {} }) {
  const client = new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: email, pass: password },
    logger: false,
  });

  await client.connect();
  const found = [];
  const ignoredIds = [];
  try {
    // "Todos" / "All Mail": incluye los correos archivados.
    const boxes = await client.list();
    const all = boxes.find((b) => b.specialUse === '\\All');
    const lock = await client.getMailboxLock(all ? all.path : 'INBOX', { readOnly: true });
    try {
      onProgress('Buscando alertas de BAC…');
      const uids = await client.search({ gmraw: `from:${SENDER} after:${gmailDate(since)}` }, { uid: true });
      if (!uids || !uids.length) return { found, ignoredIds };

      const fresh = [];
      for await (const msg of client.fetch(uids, { envelope: true, uid: true }, { uid: true })) {
        const id = msg.envelope.messageId || `uid-${msg.uid}`;
        if (!knownIds.has(id)) fresh.push({ uid: msg.uid, id });
      }
      onProgress(`${fresh.length} correos nuevos de ${uids.length}`);

      let n = 0;
      for (const { uid, id } of fresh) {
        const msg = await client.fetchOne(String(uid), { source: true }, { uid: true });
        const mail = await simpleParser(msg.source);
        const body = mail.html || mail.text || '';
        const tx = parseBacEmail({ subject: mail.subject || '', body });
        if (tx) found.push({ ...tx, id, source: 'gmail' });
        else ignoredIds.push(id);
        if (++n % 10 === 0) onProgress(`Leyendo correos… ${n}/${fresh.length}`);
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => {});
  }
  return { found, ignoredIds };
}

module.exports = { fetchBacMovements };
