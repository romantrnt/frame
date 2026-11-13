import { useState, useEffect, useRef } from 'react';
import { Routes, Route, NavLink, Link, useLocation, useNavigate } from 'react-router-dom';
import { Search, Bell, X, Play, Check, ArrowUpRight, Command, Menu, Settings, Shield, User, Bookmark, Clock, Clapperboard } from 'lucide-react';
import { shows, getCatalog, readStorage, writeStorage } from './data';
import { HomePage, CatalogPage, LibraryPage, HistoryPage, CollectionsPage, NotFoundPage } from './pages/BrowsePages';
import { TitlePage, WatchPage } from './pages/TitlePages';
import { ProfilePage, SettingsPage, AdminPage } from './pages/AccountPages';
import { initEngine } from './engine';

type ViewerProfile = { name: string; avatar: string };
const avatarSymbols: Record<string, { symbol: string; color: string; background: string }> = {
 orbit: { symbol: '✳', color: '#e4e4df', background: '#303133' }, portal: { symbol: '◎', color: '#bcf470', background: '#263421' },
 ladybug: { symbol: '✿', color: '#ff8096', background: '#48232d' }, star: { symbol: '✦', color: '#ffd98a', background: '#463826' },
 chemistry: { symbol: 'Br', color: '#8bd5c3', background: '#213c36' }, moon: { symbol: '☾', color: '#a8c2ff', background: '#273550' },
};
const readViewer = (): ViewerProfile => ({ name: 'Киноман', avatar: 'orbit', ...readStorage<Partial<ViewerProfile>>('frame:profile', {}) });

export default function App(){
 const [,setCatalogRevision]=useState(0);
 const [person,setPerson]=useState<ViewerProfile>(readViewer);
 const avatar=avatarSymbols[person.avatar] || avatarSymbols.orbit;
 const [library,setLibrary]=useState<string[]>(()=>readStorage('frame:library',['rick','ladybug']));
 const [notificationsRead,setNotificationsRead]=useState(()=>readStorage<boolean>('frame:notifications-read',false)===true);
 const [toast,setToast]=useState(''); const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const [search,setSearch]=useState(false);const [query,setQuery]=useState('');const [notifications,setNotifications]=useState(false);const [profile,setProfile]=useState(false);const [mobile,setMobile]=useState(false);
 const location=useLocation();const navigate=useNavigate(); const searchRef=useRef<HTMLInputElement>(null);const searchDialogRef=useRef<HTMLElement>(null);
 const notify=(message:string)=>{setToast(message);if(timer.current)clearTimeout(timer.current);timer.current=setTimeout(()=>setToast(''),3500)};
 const toggleLibrary=(id:string)=>{setLibrary(prev=>{const added=!prev.includes(id);const next=added?[...prev,id]:prev.filter(x=>x!==id);writeStorage('frame:library',next);return next});};
 useEffect(()=>{initEngine().then(()=>window.dispatchEvent(new Event('frame:engine-ready')))},[]);
 useEffect(()=>{
  const refreshProfile=()=>setPerson(readViewer());
  const refreshCatalog=()=>setCatalogRevision(value=>value+1);
  const applyPreferences=()=>{ const settings=readStorage<{reduceMotion?:boolean;spoilerSafe?:boolean}>('frame:settings',{}); document.documentElement.classList.toggle('reduce-motion',Boolean(settings?.reduceMotion)); document.documentElement.classList.toggle('spoiler-safe',Boolean(settings?.spoilerSafe)); };
  const refreshStorage=(event:StorageEvent)=>{if(event.key==='frame:profile'||event.key===null)refreshProfile();if(event.key==='frame:admin:catalog'||event.key===null)refreshCatalog();if(event.key==='frame:settings'||event.key===null)applyPreferences();if(event.key==='frame:notifications-read'||event.key===null)setNotificationsRead(readStorage<boolean>('frame:notifications-read',false)===true)};
  applyPreferences();
  window.addEventListener('frame:profile-updated',refreshProfile);
  window.addEventListener('frame:catalog-updated',refreshCatalog);
  window.addEventListener('frame:settings-updated',applyPreferences);
  window.addEventListener('storage',refreshStorage);
  return()=>{window.removeEventListener('frame:catalog-updated',refreshCatalog);window.removeEventListener('frame:profile-updated',refreshProfile);window.removeEventListener('frame:settings-updated',applyPreferences);window.removeEventListener('storage',refreshStorage)};
 },[]);
 useEffect(()=>{setPerson(readViewer())},[location.pathname]);
 useEffect(()=>{window.scrollTo({top:0});setSearch(false);setProfile(false);setNotifications(false);setMobile(false);document.title=location.pathname.startsWith('/watch/')?'FRAME — просмотр':'FRAME'},[location.pathname]);
 useEffect(()=>{const h=(e:KeyboardEvent)=>{if((e.metaKey||e.ctrlKey)&&e.key==='k'){e.preventDefault();setSearch(v=>!v)}if(e.key==='Escape'){setSearch(false);setNotifications(false);setProfile(false);setMobile(false)}};window.addEventListener('keydown',h);return()=>window.removeEventListener('keydown',h)},[]);
 useEffect(()=>{if(!search)return;const previous=document.activeElement as HTMLElement;searchRef.current?.focus();const overflow=document.body.style.overflow;document.body.style.overflow='hidden';const trap=(event:KeyboardEvent)=>{if(event.key!=='Tab')return;const items=Array.from(searchDialogRef.current?.querySelectorAll<HTMLElement>('button,a[href],input')||[]);const first=items[0],last=items[items.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}};document.addEventListener('keydown',trap);return()=>{document.body.style.overflow=overflow;document.removeEventListener('keydown',trap);previous?.focus()}},[search]);
 const api={library,toggleLibrary,notify};
 const results=getCatalog().filter(s=>`${s.title} ${s.originalTitle} ${s.genres.join(' ')}`.toLowerCase().includes(query.toLowerCase()));
 const immersive=location.pathname.startsWith('/watch/')||location.pathname.startsWith('/title/');
 return <><header className={`header ${immersive?'header-immersive':''}`}><Link to="/" className="brand" aria-label="FRAME — главная"><span className="brand-mark"><Play size={18} fill="currentColor" strokeWidth={0}/></span>frame<span className="brand-dot">.</span></Link><nav className="desktop-nav" aria-label="Главная навигация"><NavLink to="/" end>Главная</NavLink><NavLink to="/catalog">Каталог</NavLink><NavLink to="/new">Новинки</NavLink><NavLink to="/library">Коллекция</NavLink></nav><div className="header-tools"><button className="search-trigger" onClick={()=>setSearch(true)} aria-label="Поиск"><Search size={18}/><span>Поиск</span><kbd>⌘ K</kbd></button><div className="popover-host"><button className={`icon-btn ${notifications?'active':''}`} aria-label="Уведомления" onClick={()=>{setNotifications(!notifications);setProfile(false)}}><Bell size={20}/>{!notificationsRead&&<i className="notification-dot"/>}</button>{notifications&&<div className="popover notifications"><h3>Что нового</h3><p className="muted">Обновления каталога</p><Link to="/title/rick"><span className="notice-icon green"><Play size={18}/></span><div><strong>Рик и Морти</strong><p>11 серий первого сезона</p></div></Link><Link to="/collections"><span className="notice-icon purple"><Clapperboard size={18}/></span><div><strong>Тематические подборки</strong><p>Четыре подборки по жанрам</p></div></Link>{!notificationsRead&&<button className="text-button" onClick={()=>{setNotificationsRead(true);writeStorage('frame:notifications-read',true);setNotifications(false);notify('Все уведомления прочитаны')}}><Check size={15}/> Отметить прочитанным</button>}</div>}</div><div className="popover-host"><button className="avatar-button" style={{color:avatar.color,background:avatar.background}} aria-label="Открыть меню профиля" onClick={()=>{setProfile(!profile);setNotifications(false)}}><span aria-hidden="true">{person.avatar==='orbit'?<User size={19}/>:avatar.symbol}</span></button>{profile&&<div className="popover profile-menu"><div className="profile-menu-name">{person.name}</div><Link to="/profile"><User size={18}/>Мой профиль</Link><Link to="/library"><Bookmark size={18}/>Моя коллекция</Link><Link to="/history"><Clock size={18}/>История просмотра</Link><Link to="/settings"><Settings size={18}/>Настройки</Link><Link to="/admin"><Shield size={18}/>Управление</Link></div>}</div><button className="icon-btn mobile-menu-button" aria-label="Открыть навигацию" onClick={()=>setMobile(!mobile)}>{mobile?<X/>:<Menu/>}</button></div></header>{mobile&&<nav className="mobile-nav"><Link to="/">Главная</Link><Link to="/catalog">Каталог</Link><Link to="/new">Новинки</Link><Link to="/library">Моя коллекция</Link><Link to="/profile">Профиль</Link><Link to="/admin">Управление</Link></nav>}
 <main><Routes><Route path="/" element={<HomePage {...api}/>}/><Route path="/catalog" element={<CatalogPage {...api}/>}/><Route path="/new" element={<CatalogPage {...api} latest/>}/><Route path="/library" element={<LibraryPage {...api}/>}/><Route path="/history" element={<HistoryPage {...api}/>}/><Route path="/collections" element={<CollectionsPage {...api}/>}/><Route path="/title/:id" element={<TitlePage {...api}/>}/><Route path="/watch/:id" element={<WatchPage {...api}/>}/><Route path="/profile" element={<ProfilePage notify={notify}/>}/><Route path="/settings" element={<SettingsPage notify={notify}/>}/><Route path="/admin" element={<AdminPage shows={shows} notify={notify}/>}/><Route path="*" element={<NotFoundPage/>}/></Routes></main>
 {!location.pathname.startsWith('/watch/')&&<footer><Link to="/" className="brand"><span className="brand-mark"><Play size={16} fill="currentColor" strokeWidth={0}/></span>frame.</Link><div><Link to="/settings">Настройки</Link><Link to="/admin">Управление</Link></div></footer>}
 {search&&<div className="modal-backdrop" onClick={()=>setSearch(false)}><section ref={searchDialogRef} className="search-dialog" role="dialog" aria-modal="true" aria-label="Поиск по каталогу" onClick={e=>e.stopPropagation()}><div className="search-input-row"><Search size={22}/><input ref={searchRef} placeholder="Название или жанр" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&results[0])navigate(`/title/${results[0].id}`)}}/><button className="icon-btn" aria-label="Закрыть поиск" onClick={()=>setSearch(false)}><X size={20}/></button></div><div className="search-result-list"><p className="dialog-label">{query?`Найдено: ${results.length}`:'В каталоге'}</p>{results.length?results.map(s=><Link to={`/title/${s.id}`} className="search-result" key={s.id}><img src={s.poster} alt=""/><div><strong>{s.title}</strong><small>{s.year} · {s.genres.slice(0,2).join(', ')}</small></div><span className="search-rating">★ {s.rating}</span><ArrowUpRight size={18}/></Link>):<div className="search-no-results">Такой истории пока нет.<small>Попробуй «Рик», «фантастика» или «Стар».</small></div>}</div><div className="search-hint"><span><Command size={12}/> K — открыть поиск</span><span>Esc — закрыть</span></div></section></div>}
 {toast&&<div className="snackbar" role="status"><Check size={18}/>{toast}<button aria-label="Закрыть уведомление" onClick={()=>setToast('')}><X size={16}/></button></div>}
 </>;
}
