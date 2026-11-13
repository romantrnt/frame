import { Link } from 'react-router-dom';
import { Play, Plus, Check, ArrowUpRight, ArrowRight, Star, Sparkles } from 'lucide-react';
import type { Show } from '../data';
export function ShowLogo({show,large=false}:{show:Show;large?:boolean}){
 if(['rick','breaking','ladybug','star'].includes(show.id))return <div className={`show-logo logo-${show.id} ${large?'large':''}`}><img src={`/assets/${show.id}-logo.${['rick','breaking'].includes(show.id)?'svg':'png'}`} alt={show.title}/></div>;
 return <div className={`show-logo logo-${show.id} ${large?'large':''}`} aria-label={show.title}>{show.id==='breaking'?<><span><i><small>35</small>Br</i>eaking</span><span><i><small>56</small>Ba</i>d</span></>:show.id==='rick'?<><span>Rick <em>and</em> Morty</span><small>РИК И МОРТИ</small></>:show.id==='ladybug'?<><span>Miraculous</span><small>ЛЕДИ БАГ И СУПЕР-КОТ</small></>:show.id==='star'?<><span>STAR</span><small>ПРОТИВ СИЛ ЗЛА</small></>:<span>{show.title}</span>}</div>
}
export function PosterCard({show,library,toggleLibrary,index}:{show:Show;library:string[];toggleLibrary:(id:string)=>void;index?:number}){
 const saved=library.includes(show.id);
 return <article className="poster-card"><Link to={`/title/${show.id}`} className="poster-art" aria-label={`Открыть ${show.title}`}><img src={show.poster} alt={show.title} loading="lazy"/><span className="rating"><Star size={12} fill="currentColor"/>{show.rating.toFixed(1)}</span>{index!==undefined&&<span className="rank">{index+1}</span>}<span className="poster-play"><Play size={23} fill="currentColor"/></span></Link><button className={`save-small ${saved?'saved':''}`} aria-label={saved?`Убрать ${show.title} из избранного`:`Добавить ${show.title} в избранное`} onClick={()=>toggleLibrary(show.id)}>{saved?<Check size={17}/>:<Plus size={17}/>}</button><Link className="poster-title" to={`/title/${show.id}`}>{show.title}</Link><p>{show.year}<span>•</span>{show.genres[0]}<span>•</span>{show.age}</p></article>
}
export function SectionHead({title,sub,to,label='Смотреть всё'}:{title:string;sub?:string;to?:string;label?:string}){return <div className="section-head"><div><h2>{title}</h2>{sub&&<p>{sub}</p>}</div>{to&&<Link to={to}>{label}<ArrowRight size={17}/></Link>}</div>}
export function EmptyState({title,description,to='/catalog',label='Открыть каталог'}:{title:string;description:string;to?:string;label?:string}){return <div className="empty-state"><Sparkles size={34}/><h2>{title}</h2><p>{description}</p><Link className="btn btn-primary" to={to}>{label}<ArrowUpRight size={18}/></Link></div>}
