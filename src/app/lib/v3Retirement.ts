// Policy for the isolated, empty-legacy staging database. Legacy reports stay readable.
export function retiredPage(path:string){
  return /^\/dashboard\/(admin|city)\/(bonuses|commission-testing|ranks|packages|pins|pin-requests|load|flushout|pos|resellers\/(register|upgrade))(?:\/|$)/.test(path)
}
export function retiredApi(path:string,method:string){
  const route=path.replace(/\/+$/,'')
  if(/^\/api\/cron\/(process-product-binary|process-unilevel|expire-binary-points|expire-product-pu|reset-ranks|expire-pin-requests)$/.test(route))return true
  if(/^\/api\/(admin\/commission-testing|admin\/settings\/(unilevel|registration-bonuses|product-binary-match|package-binary-reward)|reseller\/product-binary-pool|city\/pins\/verify(?:-upgrade)?)(?:\/|$)/.test(route))return true
  if(['GET','HEAD','OPTIONS'].includes(method))return false
  if(/^\/api\/(admin|city|reseller)\/(orders|pos|pins|pin-requests|packages|load|ranks|bonuses)(?:\/|$)/.test(route))return true
  return /^\/api\/(admin|city)\/resellers\/(register|upgrade|send-welcome-sms)$/.test(route)||
    (method==='POST'&&/^\/api\/(admin|city|regional|provincial)\/resellers$/.test(route))
}
