// Backup ANTES de renomear "FAZENDA - X" / "FLORESTA - X" para "COMBOIO - X".
// Grava em scripts/exports/ dois arquivos:
//   backup-rename-comboio-<data>.json  — id + valor antigo de cada linha afetada
//   desfazer-rename-comboio-<data>.sql — SQL que devolve exatamente os nomes antigos
// Uso: node scripts/backup-rename-comboio.js   (rodar de dentro de scripts/)
require('dotenv').config({ path: require('path').join(__dirname, '..', '.env'), quiet: true });
const fs = require('fs'), path = require('path');
const { Client } = require('pg');

const ALVO = `(%s like 'FAZENDA - %%' or %s like 'FLORESTA - %%')`;
const TABELAS = [
  ['locais', 'nome'],
  ['tanques', 'local_abastecimento'],
  ['tanque_entradas', 'local_abastecimento'],
  ['cadastro', 'local_abastecimento'],
  ['maq_abastecimento', 'tanque_posto'],
];

const client = new Client({
  host: process.env.SUPABASE_DB_HOST, port: Number(process.env.SUPABASE_DB_PORT || 5432),
  database: process.env.SUPABASE_DB_NAME, user: process.env.SUPABASE_DB_USER,
  password: process.env.SUPABASE_DB_PASSWORD, ssl: { rejectUnauthorized: false },
});

(async () => {
  await client.connect();
  const hoje = new Date().toISOString().slice(0, 10);
  const dump = { gerado_em: new Date().toISOString(), tabelas: {} };
  let undo = '-- Desfaz o rename COMBOIO (gerado em ' + new Date().toISOString() + ').\n'
           + '-- Aplicar com: node scripts/apply-sql.js ../scripts/exports/desfazer-rename-comboio-' + hoje + '.sql\n'
           + 'alter table cadastro disable trigger trg_cadastro_protect_owner_fields;\n'
           + 'alter table cadastro disable trigger trg_validar_tipos_locais;\n';
  let total = 0;

  for (const [tab, col] of TABELAS) {
    const cond = ALVO.replace(/%s/g, col);
    const r = await client.query(`select id, ${col} as v from ${tab} where ${cond} order by id`);
    dump.tabelas[tab + '.' + col] = r.rows.map(x => ({ id: x.id, valor: x.v }));
    total += r.rowCount;
    console.log('  ' + (tab + '.' + col).padEnd(34) + String(r.rowCount).padStart(5) + ' linha(s)');
    for (const row of r.rows) {
      undo += `update ${tab} set ${col} = ${quote(row.v)} where id = ${row.id};\n`;
    }
  }
  undo += 'alter table cadastro enable trigger trg_cadastro_protect_owner_fields;\n'
        + 'alter table cadastro enable trigger trg_validar_tipos_locais;\n';

  const dir = path.join(__dirname, 'exports');
  fs.mkdirSync(dir, { recursive: true });
  const fJson = path.join(dir, 'backup-rename-comboio-' + hoje + '.json');
  const fSql  = path.join(dir, 'desfazer-rename-comboio-' + hoje + '.sql');
  fs.writeFileSync(fJson, JSON.stringify(dump, null, 2), 'utf8');
  fs.writeFileSync(fSql, undo, 'utf8');
  console.log('\n  total: ' + total + ' linha(s)');
  console.log('  backup:   ' + fJson);
  console.log('  desfazer: ' + fSql);
  await client.end();
})().catch(e => { console.error('ERRO:', e.message); process.exit(1); });

function quote(s) { return "'" + String(s).replace(/'/g, "''") + "'"; }
