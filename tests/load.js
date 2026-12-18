// テスト用：ブラウザ向けスクリプトを Node で読み込む
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.join(__dirname, '..');
globalThis.window = globalThis;
const run = f => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
(globalThis.Dopa ??= {}).loadScript = async f => run(f);
module.exports = { run, root };
