import {createCipheriv,createDecipheriv,createHmac,randomBytes} from 'node:crypto'

function key(){
 const secret=process.env.KYC_ENCRYPTION_SECRET||process.env.JWT_SECRET
 if(!secret)throw Error('Verification storage unavailable')
 return createHmac('sha256',secret).update('hiroma-v3-private-kyc-v1').digest()
}

export function encryptProof(user:string,data:{number:string;id:string;selfie:string}){
 const iv=randomBytes(12)
 const cipher=createCipheriv('aes-256-gcm',key(),iv)
 cipher.setAAD(Buffer.from(user))
 const payload=Buffer.concat([cipher.update(JSON.stringify(data),'utf8'),cipher.final()])
 return Buffer.concat([iv,cipher.getAuthTag(),payload])
}

export function decryptProof(user:string,proof:Uint8Array){
 const cipher=createDecipheriv('aes-256-gcm',key(),proof.slice(0,12))
 cipher.setAAD(Buffer.from(user))
 cipher.setAuthTag(proof.slice(12,28))
 return JSON.parse(Buffer.concat([cipher.update(proof.slice(28)),cipher.final()]).toString('utf8'))
}
