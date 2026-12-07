export const V4_MARKETPLACE="0:cc3972b1f2910d4e03dfb0a249e6c13d08fc4cb32affb6b490b86cf635d8889f";
export function mainnetRuntime(marketplace){
 const version=marketplace===V4_MARKETPLACE?"v4":"v3";
 const port=version==="v4"?8789:8788;
 return Object.freeze({version,chainVersion:version+"-mainnet",port,
  relayUrl:"http://127.0.0.1:"+port,etc:"/etc/ton-"+version+"-mainnet-",
  state:"/var/lib/ton-"+version+"-mainnet-"});
}
export function assertMainnetRuntimeVersion(marketplace,declared="v3-mainnet"){
 const runtime=mainnetRuntime(marketplace);
 if(declared!==runtime.chainVersion)throw Error("Mainnet runtime and Marketplace version mismatch");
 return runtime;
}
export function assertV4StagePaths(runtime,configPath,out){
 if(runtime.version==="v4"&&(configPath!==runtime.etc+"settlement/config.json"||out!==runtime.state+"settlement"))
  throw Error("V4 requires isolated settlement configuration and state");
}

export const V4_DEPLOYMENT=Object.freeze({marketplace:V4_MARKETPLACE,escrow:"0:49b8c35a15bec491e251e80220f6752e0cac4e5006cc6f3eba678fc2c8d27d16",coordinator:"0:57a5adb9429a012a8b170c727e44e4226e831810f4f3c1d9628f60e15c45ef19",verifier:"0:413b61416e20407d6d49d7e2c52d10f876b1d26c6908efdbaf86c460bf493027",treasury:"0:132954d3ce0d2195c01dd6005096f07a26b4cc46281f27077686cca4692503d7"});
