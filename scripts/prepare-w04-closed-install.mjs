// Review-only assembly; same outer-transaction pattern as prepare-v4-admin-center-install.
// No connection, execution, signer, credentials, or COMMIT output.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {activationProofSource} from './w04-activation/proof-source.mjs';
if(process.argv.length===3&&process.argv[2]==='--activation-proof-module'){process.stdout.write(activationProofSource());process.exit(0);}
const root = new URL('../supabase/operations/', import.meta.url);
const files = [
  ['w04-official-draft-repository.sql','1cb02b99cc3020311282c5d5e2cf5488e8941f0ea35480029dfab591590f8e38'],
  ['w04-official-product-admission.sql','d4be9d1ae5e7e8af21cab48fa284b3ef5679e9e74ef171e9f514b2abb569f309'],
  ['w04-official-product-publication.sql','ff1e73f215bdce62198a44d2788b83be48a031babc5e5427c7ef5d509c38ca47'],
  ['w04-official-product-admin-integration.sql','839266fd82db44164924ed7f3c12b7d05fec747c235f746bfd7ac334288d4049'],
];
// Default remains byte-for-byte the #83 review for targets with existing dependencies.
// Staging's verified four-table absence requires an explicit, distinct review envelope.
const depMode=process.argv.length===3 && process.argv[2]==='--with-closed-dependencies';
if (process.argv.length!==2 && !depMode) throw Error('Only --with-closed-dependencies is supported; no execution mode');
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
// Extract ONLY the pinned table/index/RLS/column-upgrade statements. The
// historical migration is never executed, and old grants/functions/seeds are excluded.
const dependencySources=[
 ['../migrations/20261102084524_add_telegram_nft_collection_allowlist.sql','57331a84cee3e79bd03afc7d94779ee69a8a91c3ca765deb09dda4ed033c4d34',[[4,34],[36,40]]],
 ['v4-offchain-channels.sql','9db30c3eeaa0182fbd4a54b2b958bd3a1fa38408f57d5b40b88fd2228dc90ecf',[[3,18],[20,20]]],
 ['v4-offchain-native-import.sql','a02b3ba2469d57c56cc438ef771d9e483812ea619abb968204786553fe7da7b0',[[2,5]]],
 ['v4-offchain-purchase-intents.sql','e6db9ad6aa89b8cdbf75934cf3c061d504effce377e192f0fd06604b249baa67',[[4,4]]],
 ['v4-offchain-admin-upload.sql','9888b02e4da5e6b487a4da1c28d55c9b84987d1519a034030203d9197d486238',[[11,25]]],
 ['v4-offchain-admin-upload-manual.sql','daa5cb2c95adca36d6d1f0f2c8b0298bb5e3c87002672941068090ba2dd9e8a6',[[4,12]]],
 ['v4-offchain-admin-upload-unified.sql','230d238465378578636907377b18fbb98aa92bb634a42aae0e76c12192f986b7',[[3,4]]],
];
function dependencyFragments(){
  return dependencySources.map(([file,hash,ranges])=>{
    const bytes=readFileSync(new URL(file,root));
    if(createHash('sha256').update(bytes).digest('hex')!==hash) throw Error('W04 dependency source drift: '+file);
    const lines=bytes.toString('utf8').split('\n');
    const selected=ranges.map(([from,to])=>lines.slice(from-1,to).join('\n')).join('\n');
    // All relations/columns are provably fresh; never silently accept an old shape.
    const strict=selected.replace(/^CREATE TABLE IF NOT EXISTS /im,'CREATE TABLE ')
      .replace(/add column if not exists /i,'add column ');
    if(!strict.trim().endsWith(';')||/^\s*(?:BEGIN|COMMIT|ROLLBACK|GRANT|INSERT|UPDATE|DELETE|DROP|CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION|CREATE\s+TRIGGER)\b/im.test(strict)) throw Error('W04 invalid dependency fragment: '+file);
    return '-- structural fragment '+file+' sha256='+hash+' lines '+ranges.map(x=>x.join('-')).join(',')+'\n'+strict;
  });
}
const depBefore=depMode?[
  "SET LOCAL search_path='pg_catalog';",
  readFileSync(new URL('w04-dependency-closure-precheck.sql',root),'utf8').trim(),
  ...dependencyFragments(),
  'REVOKE ALL ON TABLE public.telegram_nft_collection_allowlist,public.v4_offchain_channels,v4_channel_admin_private.asset_intake,v4_channel_admin_private.asset_manual_publication FROM PUBLIC,anon,authenticated,service_role;'
]:[];
const depAfter=depMode?[readFileSync(new URL('w04-dependency-closure-postcheck.sql',root),'utf8').trim()]:[];
process.stdout.write(['-- W04 REVIEW ONLY: disposable rehearsal, NOT a target install permit.','BEGIN;',"SET LOCAL lock_timeout='5s';","SET LOCAL statement_timeout='30s';",...depBefore,pre,...body,post,...depAfter,'ROLLBACK;',''].join('\n\n'));
