// Exact, local extraction of the existing wallet verifier. No old Edge handler,
// service_role, HTTP call, root UID, wallet seed or new signature algorithm.
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
const sourceHash='714d760133565dd35c6ab4d69941807d5f5ac784d2406ffe85de67f2cb4e3819';
export function activationProofSource(){
 const bytes=readFileSync(new URL('../../supabase/functions/v4-ops-wallet-verify/index.ts',import.meta.url));
 if(createHash('sha256').update(bytes).digest('hex')!==sourceHash)throw Error('W04_PROOF_SOURCE_DRIFT');
 const s=bytes.toString('utf8');
 const section=(a,b)=>{const i=s.indexOf(a),j=s.indexOf(b,i+1);if(i<0||j<=i)throw Error('W04_PROOF_SHAPE');return s.slice(i,j).trim()};
 // The old entry imports @ton/ton's barrel (including unrelated API clients).
 // This isolated package loads only the identical pinned wallet constructors
 // and core exports, never the legacy API client or its Zod parser.
 if(!section('import { Buffer }','// =====================================================').includes('WalletContractV4 as WalletContractV4R2'))throw Error('W04_PROOF_IMPORT_SHAPE');
 const versions=['V1R1','V1R2','V1R3','V2R1','V2R2','V3R1','V3R2','V4','V5R1'];
 const imports=['import {Buffer} from "node:buffer";','import {sha256} from "@ton/crypto";',
  'import type {Slice, StateInit} from "@ton/core";','import {Address,Cell,contractAddress,domainSignVerify,loadStateInit} from "@ton/core";',
  ...versions.map(v=>'import {WalletContract'+v+(v==='V4'?' as WalletContractV4R2':'')+'} from "@ton/ton/dist/wallets/WalletContract'+v+'.js";')].join('\n');
 const constants=['EXPECTED_NETWORK','MAX_PROOF_AGE_SECONDS','MAX_STATE_INIT_LENGTH'].map(k=>{
  const m=s.match(new RegExp('^const '+k+' = [^;]+;','m'));if(!m)throw Error('W04_PROOF_SHAPE');return m[0];
 }).join('\n');
 const loaders=section('function loadV1(', '// =====================================================');
 const verifier=section('interface VerifiedInput {','Deno.serve(');
 const result=[`// Derived only from reviewed v4-ops-wallet-verify source sha256=${sourceHash}`,imports,constants,loaders,verifier,
 'export async function verifyActivationTonProof(body: unknown, expectedDomain: string) { const input = validateRequest(body, expectedDomain); const proof = await verifyTonProof(input); return {...proof, payload: input.payload, timestamp: input.timestamp}; }',''].join('\n\n');
 if(/Deno\.serve|fetch\(|SERVICE_ROLE|SUPABASE_SECRET|v4_ops_wallet_bind/.test(result))throw Error('W04_PROOF_EXTRACT_SCOPE');
 return result;
}
