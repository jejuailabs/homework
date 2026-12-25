'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {useLocale,useTranslations} from 'next-intl';
import {GoogleAuthProvider,OAuthProvider,type AuthProvider,browserLocalPersistence,setPersistence,signInWithPopup,signInWithCustomToken} from 'firebase/auth';
import {appleLoginOn} from '@/lib/teacher-providers';
import {auth} from '@/lib/firebase-client';
import {completeGoogleRedirect,googleRedirectAvailable,googleRedirectPending,startGoogleRedirect} from '@/lib/google-redirect-login';
import {loginDestination} from '@/lib/login-destination';
import {BerryHeroStage} from './berry-hero-stage';
import {reportFailure} from '@/modules/failure-log/client';
import {ArrowRight,Check,Heart,LoaderCircle,ShieldCheck,Sparkles,Star} from 'lucide-react';

/** Which sign-in step stopped, for the operator's failure log. The entered code itself is never sent. */
class LoginStep extends Error{constructor(public stage:'code'|'auth'|'session',public code:string,public status?:number,public original?:string){super(code);}}
const errorCode=(error:unknown,fallback:string)=>(error as {code?:string})?.code||(error instanceof Error&&error.message?error.message:fallback);
const responseCode=async(res:Response,fallback:string)=>{const body=await res.json().catch(()=>({})) as {code?:string};return body.code||fallback;};
function reportLogin(error:unknown,role:'student'|'teacher'){const step=error instanceof LoginStep?error:new LoginStep('session',errorCode(error,'LOGIN_FAILED'));reportFailure({flow:'login',stage:step.stage,code:step.code,role,...(step.status?{httpStatus:step.status}:{})});}

// The sign-in screen. The home page (/) shows it with a redirect for signed-in
// users; the landing preview turns that redirect off so reviewers stay on it.
export default function LoginScreen({autoRedirect=true,compact=false,ticket=false,defaultTab='student'}:{autoRedirect?:boolean;compact?:boolean;ticket?:boolean;defaultTab?:'student'|'teacher'}={}){
  const t=useTranslations('common'),locale=useLocale(),router=useRouter();const [tab,setTab]=useState<'student'|'teacher'>(defaultTab),[code,setCode]=useState(''),[legacy,setLegacy]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[inApp,setInApp]=useState(false),[redirectAvailable,setRedirectAvailable]=useState(false);
  useEffect(()=>{setInApp(window.matchMedia('(display-mode: standalone)').matches||!!(navigator as Navigator&{standalone?:boolean}).standalone||/KAKAOTALK|NAVER\(|Instagram|FBAN|FBAV|Line\/|DaumApps|BAND\/|everytimeApp|; wv\)/i.test(navigator.userAgent));setRedirectAvailable(googleRedirectAvailable());},[]);
  useEffect(()=>{
    // Returning with the Back button may restore the original, still-busy page.
    function restore(event:PageTransitionEvent){if(event.persisted&&googleRedirectPending())window.location.reload();}
    window.addEventListener('pageshow',restore);
    return()=>window.removeEventListener('pageshow',restore);
  },[]);
  useEffect(()=>{
    const controller=new AbortController();
    if(googleRedirectPending()){
      setTab('teacher');
      setBusy(true);
      setError('');
      void (async()=>{
        try{
          try{await completeGoogleRedirect();}catch(error){throw new LoginStep('auth',errorCode(error,'GOOGLE_REDIRECT_FAILED'));}
          if(!controller.signal.aborted)await finish();
        }catch(error){
          if(!controller.signal.aborted)redirectFailure(error);
        }finally{
          if(!controller.signal.aborted)setBusy(false);
        }
      })();
    }else if(autoRedirect){
      fetch('/api/me',{cache:'no-store',signal:controller.signal}).then(async response=>{if(!response.ok)return;const me=await response.json();if(!controller.signal.aborted)router.replace(loginDestination(me.role,new URLSearchParams(window.location.search).get('next')));}).catch(()=>{});
    }
    return()=>controller.abort();
  },[router,autoRedirect]);
  async function finish(){let res:Response;try{const idToken=await auth.currentUser?.getIdToken();res=await fetch('/api/auth/session',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken})});}catch(error){throw new LoginStep('session',errorCode(error,'SESSION_NETWORK'));}if(!res.ok)throw new LoginStep('session',await responseCode(res,'SESSION_REFUSED'),res.status);let meResponse:Response;try{meResponse=await fetch('/api/me',{cache:'no-store'});}catch(error){throw new LoginStep('session',errorCode(error,'ME_NETWORK'));}if(!meResponse.ok)throw new LoginStep('session',await responseCode(meResponse,'ME_REFUSED'),meResponse.status);const me=await meResponse.json();router.push(loginDestination(me.role,new URLSearchParams(window.location.search).get('next')));}
  // The popup must open in the same tick as the tap; mobile browsers block it after an await.
  async function signInWith(provider:AuthProvider){setBusy(true);setError('');try{try{await signInWithPopup(auth,provider);await setPersistence(auth,browserLocalPersistence);}catch(error){throw new LoginStep('auth',errorCode(error,'GOOGLE_FAILED'),undefined,(error as {code?:string}).code);}await finish();}catch(error){reportLogin(error,'teacher');error=error instanceof LoginStep&&error.original?Object.assign(new Error(error.original),{code:error.original}):error;const code=(error as {code?:string}).code??(error instanceof Error&&error.message?error.message:'session');setError(`${t('loginError')} (${code.replace(/^auth\//,'')})`);}finally{setBusy(false);}}
  const google=()=>void signInWith(new GoogleAuthProvider());
  const apple=()=>{const provider=new OAuthProvider('apple.com');provider.addScope('email');provider.addScope('name');void signInWith(provider);};
  function redirectFailure(error:unknown){
    reportLogin(error,'teacher');
    const code=errorCode(error,'GOOGLE_REDIRECT_FAILED');
    setError(`${t('googleRedirectError')} (${code.replace(/^auth\//,'')})`);
  }
  async function googleRedirect(){
    setBusy(true);
    setError('');
    try{await startGoogleRedirect();}
    catch(error){redirectFailure(new LoginStep('auth',errorCode(error,'GOOGLE_REDIRECT_FAILED')));setBusy(false);}
  }
  // Google sign-in fails inside app webviews (KakaoTalk, Naver …) and home-screen app windows, so send the teacher to the real browser.
  function openExternal(){const url=window.location.href,ua=navigator.userAgent;if(/KAKAOTALK/i.test(ua))window.location.href=`kakaotalk://web/openExternal?url=${encodeURIComponent(url)}`;else if(/Android/i.test(ua))window.location.href=`intent://${url.replace(/^https?:\/\//,'')}#Intent;scheme=https;package=com.android.chrome;end`;else navigator.clipboard?.writeText(url).then(()=>setError(t('inAppCopied'))).catch(()=>{});}
  async function enter(e:React.FormEvent){e.preventDefault();if(!code.trim()||(!legacy&&!/^\d{6}$/.test(code)))return;setBusy(true);setError('');try{let res:Response;try{res=await fetch('/api/auth/student-code',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:code.trim()})});}catch(error){throw new LoginStep('code',errorCode(error,'CODE_NETWORK'));}if(!res.ok)throw new LoginStep('code',res.status===429?'rate-limit':await responseCode(res,'invalid-code'),res.status);const {customToken}=await res.json();try{await setPersistence(auth,browserLocalPersistence);await signInWithCustomToken(auth,customToken);}catch(error){throw new LoginStep('auth',errorCode(error,'TOKEN_SIGNIN_FAILED'));}await finish();}catch(error){reportLogin(error,'student');setError(t(error instanceof LoginStep&&error.code==='rate-limit'?'codeRateLimit':'codeError'));}finally{setBusy(false);}}
  const card=<section className="login-card"><div className="login-character"><img src="/characters/cat-mochi.webp" alt=""/><span><Heart size={13}/></span></div><h2>{t('welcome')}</h2><div className="segmented login-tabs" role="tablist"><button role="tab" aria-selected={tab==='student'} className={tab==='student'?'selected':''} onClick={()=>{setTab('student');setError('');}}>{t('loginStudent')}</button><button role="tab" aria-selected={tab==='teacher'} className={tab==='teacher'?'selected':''} onClick={()=>{setTab('teacher');setError('');}}>{t('loginTeacher')}</button></div>{tab==='student'?<form onSubmit={enter}><label htmlFor="entry-code">{t('code')}</label><input id="entry-code" value={code} onChange={e=>{const value=e.target.value.replace(/\s/g,'');if(legacy)setCode(e.target.value);else if(/^\d*$/.test(value))setCode(value.slice(0,6));else e.target.value=code;}} onPaste={e=>{if(legacy)return;const value=e.clipboardData.getData('text').replace(/\s/g,'').toUpperCase();e.preventDefault();if(/^\d{6}$/.test(value))setCode(value);else if(/^[A-Z0-9_-]{12}$/.test(value)){setLegacy(true);setCode(value);}else setError(t('codeError'));}} inputMode={legacy?'text':'numeric'} pattern={legacy?undefined:'[0-9]{6}'} autoComplete="off" spellCheck={false} placeholder={legacy?'ABCDEFGHIJKL':'123456'} maxLength={legacy?64:6} className={`code-input ${legacy?'':'numeric-code'}`}/><p className="field-hint">{t(legacy?'codeLegacyHint':'codeHint')}</p><button className="button primary wide" disabled={busy||(!legacy?code.length!==6:!code.trim())}>{busy?<LoaderCircle size={19} className="spin"/>:<>{t('enter')}<ArrowRight size={19}/></>}</button><button type="button" className="login-legacy-toggle" disabled={busy} onClick={()=>{setLegacy(!legacy);setCode('');setError('');}}>{t(legacy?'codeUseNumeric':'codeUseLegacy')}</button></form>:<div className="teacher-login"><p>{t('teacherHint')}</p>{inApp&&<div className="in-app-notice" role="note"><p>{t('inAppNotice')}</p><button type="button" className="button primary wide" onClick={openExternal}>{t('inAppOpen')}</button></div>}<button className="button google-button wide" disabled={busy} onClick={google}>{busy?<LoaderCircle className="spin" size={19}/>:<><span className="google-letter">G</span>{t('google')}</>}</button>{appleLoginOn()&&<button type="button" className="button apple-button" style={{width:'100%',marginTop:10,background:'#000',color:'#fff',justifyContent:'center'}} disabled={busy} onClick={apple}>{locale==='en'?'Sign in with Apple':'Apple로 로그인'}</button>}{redirectAvailable&&!inApp&&<div className="google-redirect-option"><p className="google-redirect-title">{t('googleRedirectTitle')}</p><button type="button" className="google-redirect-action" disabled={busy} onClick={googleRedirect}>{t('googleRedirectAction')}<ArrowRight size={15} aria-hidden="true"/></button></div>}<p className="field-hint admin-hint"><ShieldCheck size={15}/>{t('adminHint')}</p></div>}{error&&<p className="error-message" role="alert">{error}</p>}<div className="login-note"><span className="little-dot"/>{t('tagline')}</div></section>;
  // compact: the sign-in card alone, for public articles that already have their own heading.
  // The home page's gallery look: the same form, printed on an admission ticket.
  // Same-window sign-in only works on the registered https domain; local development shows the link for review.
  if(ticket)return <section className="ticket" aria-label={t('enter')}><div className="stub"><strong style={{fontSize:21,fontWeight:800,letterSpacing:'-.02em'}}>{locale==='en'?'Class ticket':'우리 반 입장권'}</strong><span style={{fontSize:14,fontWeight:500}}>{t('welcome')}</span></div><div className="form"><div className="tabs" role="tablist"><button type="button" role="tab" aria-selected={tab==='student'} onClick={()=>{setTab('student');setError('');}}>{locale==='en'?'Student':'학생'}</button><button type="button" role="tab" aria-selected={tab==='teacher'} onClick={()=>{setTab('teacher');setError('');}}>{locale==='en'?'Teacher':'선생님·운영자'}</button></div>{tab==='student'?<form onSubmit={enter}><label htmlFor="entry-code">{t('code')}</label><input id="entry-code" value={code} onChange={e=>{const value=e.target.value.replace(/\s/g,'');if(legacy)setCode(e.target.value);else if(/^\d*$/.test(value))setCode(value.slice(0,6));else e.target.value=code;}} onPaste={e=>{if(legacy)return;const value=e.clipboardData.getData('text').replace(/\s/g,'').toUpperCase();e.preventDefault();if(/^\d{6}$/.test(value))setCode(value);else if(/^[A-Z0-9_-]{12}$/.test(value)){setLegacy(true);setCode(value);}else setError(t('codeError'));}} inputMode={legacy?'text':'numeric'} pattern={legacy?undefined:'[0-9]{6}'} autoComplete="off" spellCheck={false} placeholder={legacy?'ABCDEFGHIJKL':'123456'} maxLength={legacy?64:6} className={`code-field ${legacy?'is-legacy':''}`}/><p className="field-hint">{t(legacy?'codeLegacyHint':'codeHint')}</p><button className="big" disabled={busy||(!legacy?code.length!==6:!code.trim())}>{busy?<LoaderCircle size={19} className="spin"/>:<>{t('enter')}<ArrowRight size={19}/></>}</button><button type="button" className="text-link" disabled={busy} onClick={()=>{setLegacy(!legacy);setCode('');setError('');}}>{t(legacy?'codeUseNumeric':'codeUseLegacy')}</button></form>:<div className="teacher"><p>{t('teacherHint')}</p>{inApp&&<div className="in-app-notice" role="note"><p>{t('inAppNotice')}</p><button type="button" className="big" onClick={openExternal}>{t('inAppOpen')}</button></div>}<button className="big" disabled={busy} onClick={google}>{busy?<LoaderCircle className="spin" size={19}/>:<><span className="google-letter">G</span>{t('google')}</>}</button>{appleLoginOn()&&<button type="button" className="button apple-button" style={{width:'100%',marginTop:10,background:'#000',color:'#fff',justifyContent:'center'}} disabled={busy} onClick={apple}>{locale==='en'?'Sign in with Apple':'Apple로 로그인'}</button>}{(redirectAvailable||process.env.NODE_ENV==='development')&&!inApp&&<div className="google-redirect-option"><p className="google-redirect-title">{t('googleRedirectTitle')}</p><button type="button" className="google-redirect-action" disabled={busy} onClick={googleRedirect}>{t('googleRedirectAction')}<ArrowRight size={15} aria-hidden="true"/></button></div>}<p className="field-hint admin-hint"><ShieldCheck size={15}/>{t('adminHint')}</p></div>}{error&&<p className="error-message" role="alert">{error}</p>}<div className="try"><a href="/try">{locale==='en'?'Try without signing in':'로그인 없이 체험하기'}</a></div></div><div className="more" style={{justifyContent:'center',gap:12,marginTop:12}}><a href="#tour" style={{padding:12,fontSize:15,textDecoration:'underline'}}>{locale==='en'?'Look around':'둘러보기'}</a><a href="/contact?from=landing" style={{padding:12,fontSize:15,textDecoration:'underline'}}>{locale==='en'?'Contact':'정식 사용·문의'}</a></div></section>;
  if(compact)return <div className="login-wrap login-wrap-compact">{card}</div>;
  return <div className="login-wrap"><section className="welcome-panel"><span className="eyebrow"><img className="login-brand-mark" src="/branding/our-classroom-mark.svg" alt="" width="25" height="25"/> OUR CLASSROOM</span><h1>{t('loginTitle')}</h1><p className="welcome-copy">{t('loginIntro')}</p><div className="character-stage stage-hero" aria-hidden="true"><span className="doodle-star s1"><Star/></span><span className="doodle-star s2"><Sparkles/></span><span className="doodle-heart"><Heart/></span><span className="ground-blob"/><BerryHeroStage/><div className="stage-sticker"><Check size={15}/>{t('easy')}</div></div><div className="companion-line"><img src="/characters/alpaca-cloud.webp" alt=""/><img src="/characters/rabbit-tori.webp" alt=""/><span>{t('easyDesc')}</span></div></section>{card}</div>;
}

