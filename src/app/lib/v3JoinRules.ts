export function usernameBase(first:string, middle:string, last:string) {
  const clean = (s:string) => s.normalize('NFD').toLowerCase().replace(/[^a-z]/g,'')
  return clean(first).slice(0,20)+clean(middle).slice(0,1)+clean(last).slice(0,1)
}

export function mobileNumber(input:string) {
  const local=input.replace(/[ ()-]/g,'').replace(/^\+?639/,'09')
  return /^09\d{9}$/.test(local) ? local : ''
}

export function validJoinEmail(email:string) {
  return email.length<=254 && /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/.test(email)
}

export function parseApplicant(body:Record<string,unknown>) {
  const field=(k:string)=>typeof body?.[k]==='string' ? body[k].trim().replace(/\s+/g,' ') : ''
  const first=field('first'), middle=field('middle'), last=field('last'), suffix=field('suffix')
  const email=field('email').toLowerCase(), mobile=mobileNumber(field('mobile'))
  if (!first || !last || [first,middle,last,suffix].some(v=>v && !/^[\p{L}\p{M} .’'-]{1,60}$/u.test(v)))
    throw Error('Enter your first and last name.')
  const base=usernameBase(first,middle,last)
  if (base.length<2) throw Error('Use at least two letters from A to Z in your name.')
  if (!mobile || !validJoinEmail(email))
    throw Error('Enter a valid email and Philippine mobile number.')
  if (typeof body.password!=='string' || body.password.trim().length<10 || Buffer.byteLength(body.password)>72 ||
      body.password!==body.confirm) throw Error('Use matching passwords with at least 10 characters and at most 72 bytes.')
  const birthday=field('birthday')
  if(!/^\d{4}-\d{2}-\d{2}$/.test(birthday)||!Number.isFinite(Date.parse(birthday))||
    new Date(birthday).toISOString().slice(0,10)!==birthday||birthday<'1900-01-01'||birthday>=new Date(Date.now()+8*3600000).toISOString().slice(0,10))
    throw Error('Check your date of birth.')
  return {first,middle,last,suffix,email,mobile,password:body.password,base,birthday}
}
