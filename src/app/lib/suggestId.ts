export function suggestId(type:string,text:string){
 const lines=text.toUpperCase().split(/\r?\n/).map(s=>s.trim())
 const candidates=new Set<string>()
 for(const line of lines){
   const value=type==='Passport'?line.match(/\b[A-Z]{1,2}\d{6,8}[A-Z]?\b/)?.[0]:
     type==='National ID'?line.match(/\b\d{4}[- ]?\d{4}[- ]?\d{4}[- ]?\d{4}\b/)?.[0]:
     type==='Driver’s License'?line.match(/\b[A-Z]\d{2}[- ]?\d{2}[- ]?\d{6}\b/)?.[0]:
     line.match(/(?:ID|TIN|PRC|CRN|PHILHEALTH|POSTAL|UMID|VOTER|PIN|REGISTRATION)(?:\s+(?:ID|NO|NUMBER))?[ .:#-]+([A-Z0-9-]{5,30})\b/)?.[1]
   if(value&&/\d{3}/.test(value))candidates.add(value)
 }
 return candidates.size===1?[...candidates][0]:''
}
