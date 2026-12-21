// Review-only assembly; same outer-transaction pattern as prepare-v4-admin-center-install.
// No connection, execution, signer, credentials, or COMMIT output.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const root = new URL('../supabase/operations/', import.meta.url);
const files = [
  ['w04-official-draft-repository.sql','1cb02b99cc3020311282c5d5e2cf5488e8941f0ea35480029dfab591590f8e38'],
  ['w04-official-product-admission.sql','d4be9d1ae5e7e8af21cab48fa284b3ef5679e9e74ef171e9f514b2abb569f309'],
  ['w04-official-product-publication.sql','ff1e73f215bdce62198a44d2788b83be48a031babc5e5427c7ef5d509c38ca47'],
  ['w04-official-product-admin-integration.sql','839266fd82db44164924ed7f3c12b7d05fec747c235f746bfd7ac334288d4049'],
];
if (process.argv.length !== 2) throw Error('Review-only generator takes no arguments');
const body = files.map(([file, hash]) => {
  const bytes=readFileSync(new URL(file,root));
  if(createHash('sha256').update(bytes).digest('hex')!==hash) throw Error('W04 source drift: '+file);
  const sql=bytes.toString('utf8').trim();
  const wrappers=[...sql.matchAll(/^(BEGIN|COMMIT|ROLLBACK);[ \t]*$/gm)];
  if (wrappers.length!==2 || wrappers[0][1]!=='BEGIN' || wrappers[1][1]!=='COMMIT' || wrappers[1].index+wrappers[1][0].length!==sql.length) throw Error('Unexpected transaction envelope: '+file);
  const prefix=sql.slice(0,wrappers[0].index);
  if(prefix.split('\n').some(x=>x.trim()&&!x.startsWith('--'))) throw Error('Non-comment before BEGIN: '+file);
  return `-- ${file} sha256=${hash}\n`+sql.slice(wrappers[0].index+wrappers[0][0].length,wrappers[1].index).trim();
});
const pre=readFileSync(new URL('w04-closed-install-precheck.sql',root),'utf8').trim();
const post=readFileSync(new URL('w04-closed-install-postcheck.sql',root),'utf8').trim();
process.stdout.write(['-- W04 REVIEW ONLY: disposable rehearsal, NOT a target install permit.','BEGIN;',"SET LOCAL lock_timeout='5s';","SET LOCAL statement_timeout='30s';",pre,...body,post,'ROLLBACK;',''].join('\n\n'));
