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
