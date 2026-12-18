import {memberOrigin} from './v3Stage'

export function resellerToolOrigin(host:string|null,method:string|null,origin:string|null){
  const portal=memberOrigin()
  return !!portal&&host===new URL(portal).host&&(method==='GET'||origin===portal)
}
