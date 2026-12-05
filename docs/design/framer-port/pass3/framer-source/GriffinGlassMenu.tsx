import * as React from "react"
import SpeakerChatReference, { GriffinNavigation } from "./SpeakerChatReference.tsx"
import { addPropertyControls, ControlType } from "framer"

interface Props { style?: React.CSSProperties; previewOpen?: boolean; blur?: number; workforceLink?: string; workforceView?: React.ReactNode; inspectWorkforce?: boolean; inspectSettings?: boolean; inspectCustomize?: string; inspectSettingsPage?: string }
const ease = "cubic-bezier(.22,.65,.25,1)"
const main = ["Home", "Workforce", "Projects", "Connections", "More"]
const pinned = ["Desktop layout", "Memory Vault plan"]
const chats = ["Home sidebar design", "Griffin greeting", "Agent Chat preview", "Neuron animations", "3D workspace notes", "Local model setup"]
const button: React.CSSProperties = { background: "transparent", border: 0, padding: 0, color: "inherit", font: "inherit", cursor: "pointer", boxSizing: "border-box" }
const glyphs: Record<string,string> = {
 Home:'<path d="M3 10.5 12 3l9 7.5V21h-6v-5a3 3 0 0 0-6 0v5H3z"/>',
 Workforce:'<circle cx="6" cy="6" r="3.5"/><circle cx="18" cy="6" r="3.5"/><circle cx="6" cy="18" r="3.5"/><circle cx="18" cy="18" r="3.5"/>',
 Projects:'<path d="M3 7a2 2 0 0 1 2-2h4l3 3h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
 Connections:'<path d="M4 8a1 1 0 0 1 1-1h4a2.6 2.6 0 1 1 5 0h4a1 1 0 0 1 1 1v4a2.6 2.6 0 1 1 0 5v4h-5a2.6 2.6 0 1 0-5 0H4v-5a2.6 2.6 0 1 0 0-5Z"/>',
 More:'<circle cx="5" cy="12" r="1.45" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.45" fill="currentColor" stroke="none"/><circle cx="19" cy="12" r="1.45" fill="currentColor" stroke="none"/>',
 Search:'<circle cx="10.6" cy="10.6" r="6.3"/><path d="m16 16 5 5"/>',
 New:'<path d="M12 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M10 15l1-4 8-8 3 3-8 8Z"/>',
 VM:'<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8m-4-4v4"/>',
 Settings:'<path d="m10 3 4 0 .7 2.4 2 .9L19 5.7l2 3.5-1.8 1.7v2.2l1.8 1.7-2 3.5-2.3-.6-2 .9-.7 2.4h-4l-.7-2.4-2-.9-2.3.6-2-3.5 1.8-1.7v-2.2L3 9.2l2-3.5 2.3.6 2-.9Z"/><circle cx="12" cy="12" r="3"/>'
}
const icon = (name:string,size:number,style?:React.CSSProperties) => <svg aria-hidden="true" width={size} height={size} style={style} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{__html:glyphs[name]}} />;



const settingGlyphs: Record<string,string> = {
  Customize:'<path d="M3 8h9m4 0h5M3 16h4m4 0h10"/><circle cx="14" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>',
  Usage:'<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m5 15 4-4 3 2 4-5 3 3"/>',
  Notifications:'<path d="M5 16c2-2 2-3 2-7a5 5 0 0 1 10 0c0 4 0 5 2 7H5Zm5 3a2 2 0 0 0 4 0"/>',
  Voice:'<path d="M4 10v4m4-7v10m4-14v18m4-14v10m4-7v4"/>',
  Devices:'<path d="m9 15 6-6m-7 2-3 3a3 3 0 0 0 4 4l3-3m0-6 3-3a3 3 0 0 1 4 4l-3 3"/>',
  Memory:'<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v12c0 4 14 4 14 0V6M5 12c0 4 14 4 14 0"/>',
  Import:'<path d="M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5"/>',
  Safety:'<path d="m12 3 7 3v6c0 5-4 8-7 9-3-1-7-4-7-9V6l7-3Z"/><path d="m9 12 2 2 4-4"/>',
  Security:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/>',
  Storage:'<path d="M4 11h16l-2-6H6l-2 6Z"/><rect x="4" y="11" width="16" height="8" rx="2"/><path d="M7 15h4"/>',
  Data:'<rect x="4" y="4" width="16" height="4" rx="1"/><path d="M5 8v11h14V8m-9 4h4"/>',
  Back:'<path d="m15 5-7 7 7 7"/>',
  Info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  Next:'<path d="m9 5 7 7-7 7"/>'
}
function settingIcon(name:string,size=18){
    if (name==="Settings" || name==="VM") return icon(name,size)
    return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{__html:settingGlyphs[name]}}/>
}
const sections = [
    [["Usage","Usage & credits"],["Notifications","Notifications"],["Voice","Voice"]],
    [["VM","Virtual Computer"],["Devices","Connected devices"],["Memory","Memory Vault"],["Import","Import memory"]],
    [["Safety","Safety & permissions"],["Security","Security & Passcode"],["Storage","Storage"],["Data","Data controls"]]
]
const groupStyle: React.CSSProperties={minWidth:0,border:"1px solid rgba(255,255,255,.085)",borderRadius:13,background:"linear-gradient(145deg,#1d1d1d,#191919)",overflow:"hidden",display:"flex",flexDirection:"column"}
const settingsRound: React.CSSProperties={...button,display:"grid",placeItems:"center",width:35,height:35,borderRadius:"50%",border:"1px solid #323232",background:"#1b1b1b",color:"#f3f3f3"}
function SettingsRows({info,onCustomize,onPage,enabled}:{info:boolean;onCustomize:()=>void;onPage:(page:string)=>void;enabled:boolean}){
    const row:React.CSSProperties={display:"grid",gridTemplateColumns:"19px minmax(0,1fr) 12px",gap:10,alignItems:"center",padding:"0 12px",fontSize:13.5,minHeight:30,flex:"1 0 30px",color:"#f2f2f2"}
    return <section aria-label="Settings options" style={{flex:"1 1 0",minHeight:0,overflowY:"auto",overscrollBehavior:"contain",scrollbarWidth:"none",boxSizing:"border-box",padding:"8px 14px 0"}}>
      <div style={{minHeight:"100%",display:"flex",flexDirection:"column",gap:10,paddingBottom:1,boxSizing:"border-box"}}>
        {info && <div role="status" style={{fontSize:12,lineHeight:1.4,padding:10,borderRadius:9,background:"#222",color:"#ddd"}}>Settings for this Griffin workspace. Individual settings are not connected in this preview.</div>}
        <div style={{...groupStyle,flex:"0 0 auto"}}>
          <button type="button" onClick={onCustomize} aria-label="Customize Griffin" tabIndex={enabled?0:-1} style={{...button,...row,minHeight:50,flex:"1 0 auto",padding:"6px 12px",boxSizing:"border-box",textAlign:"left"}}>
            {settingIcon("Customize")}<span><span style={{display:"block",fontWeight:560}}>Customize Griffin</span><span style={{display:"block",marginTop:3,fontSize:11.5,color:"#bcbcbc"}}>Personality and preferences</span></span><span style={{color:"#aaa"}}>{settingIcon("Next",12)}</span>
          </button>
        </div>
        {sections.map((group,i)=><div key={i} style={{...groupStyle,flex:"1 0 auto"}}>
          {group.map(([kind,label],index)=><button key={label} type="button" tabIndex={enabled?0:-1} onClick={()=>onPage(label)} style={{...button,...row,textAlign:"left",borderTop:index?"1px solid #2b2b2b":undefined}}>{settingIcon(kind)}<span>{label}</span><span style={{color:"#aaa"}}>{settingIcon("Next",12)}</span></button>)}
        </div>)}
      </div>
    </section>
}


type CustomizeTab = "Personality" | "Rules"
function CustomizeRows({active,setActive,enabled}:{active:CustomizeTab;setActive:(tab:CustomizeTab)=>void;enabled:boolean}){
    const [mood,setMood]=React.useState("Calm"),[tone,setTone]=React.useState("Direct")
    const [warmth,setWarmth]=React.useState(50),[detail,setDetail]=React.useState(50)
    const [preferences,setPreferences]=React.useState("")
    const [ruleHint,setRuleHint]=React.useState("")
    const tab=enabled?0:-1
    const typeStyle:React.CSSProperties={color:"#bbb",background:"transparent",border:0,font:"inherit",padding:"4px 0"}
    const row:React.CSSProperties={display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,minHeight:43,padding:"0 12px",fontSize:13.5}
    return <section aria-label="Customize Griffin options" style={{flex:"1 1 0",minHeight:0,overflowY:"auto",overscrollBehavior:"contain",scrollbarWidth:"none",padding:"6px 14px 12px"}}>
        <div role="group" aria-label="Customize Griffin views" style={{display:"grid",gridTemplateColumns:"1fr 1fr",padding:2,border:"1px solid #333",borderRadius:20,background:"#1d1d20",marginBottom:13}}>
            {(["Personality","Rules"] as const).map(k=><button key={k} type="button" aria-pressed={active===k} onClick={()=>setActive(k)} tabIndex={tab} style={{...button,minHeight:34,borderRadius:18,fontSize:13,fontWeight:650,background:active===k?"linear-gradient(#535358,#45454a)":"transparent"}}>{k}</button>)}
        </div>
        {active==="Personality"? <>
            <div style={{...groupStyle,marginBottom:10}}>
                <label style={row}>Mood<select aria-label="Mood" tabIndex={tab} style={typeStyle} value={mood} onChange={e=>setMood(e.target.value)}>{["Calm","Upbeat","Focused"].map(x=><option key={x} style={{background:"#222"}}>{x}</option>)}</select></label>
                <label style={{...row,borderTop:"1px solid #303030"}}>Tone<select aria-label="Tone" tabIndex={tab} style={typeStyle} value={tone} onChange={e=>setTone(e.target.value)}>{["Direct","Friendly","Formal"].map(x=><option key={x} style={{background:"#222"}}>{x}</option>)}</select></label>
            </div>
            <div style={{...groupStyle,marginBottom:16}}>
                <label style={row}>Warmth<input type="range" aria-label="Warmth" tabIndex={tab} value={warmth} onChange={e=>setWarmth(Number(e.target.value))} style={{width:88,accentColor:"#4e9ef7"}}/></label>
                <label style={{...row,borderTop:"1px solid #303030"}}>Detail<input type="range" aria-label="Detail" tabIndex={tab} value={detail} onChange={e=>setDetail(Number(e.target.value))} style={{width:88,accentColor:"#4e9ef7"}}/></label>
            </div>
            <label style={{display:"block",fontSize:13,fontWeight:650,color:"#dedede"}}>How Griffin responds
                <textarea aria-label="How Griffin responds" tabIndex={tab} value={preferences} onChange={e=>setPreferences(e.target.value)} placeholder="Be direct. Explain what you’re unsure about." style={{display:"block",boxSizing:"border-box",width:"100%",minHeight:75,marginTop:7,padding:10,resize:"vertical",font:"inherit",fontWeight:400,lineHeight:1.45,color:"#f2f2f2",background:"#1d1d1d",border:"1px solid #393939",borderRadius:12}}/>
            </label>
        </> : <>
            {[["Always ask","Pause for approval when a rule matches."],["Allow without asking","Continue only for actions you’ve already approved."]].map(([title,description])=><div key={title} style={{...groupStyle,marginBottom:10,padding:11,display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",alignItems:"center",gap:7}}>
                <div><strong style={{display:"block",fontSize:13.5,marginBottom:4}}>{title}</strong><span style={{fontSize:11.5,lineHeight:1.4,color:"#bdbdbd"}}>{description}</span></div>
                <button type="button" aria-label={"Add rule: "+title} tabIndex={tab} onClick={()=>setRuleHint("Rule editing isn’t connected in this preview.")} style={{...button,fontSize:11.5,whiteSpace:"nowrap",padding:"7px 9px",borderRadius:16,background:"#333"}}>Add rule</button>
            </div>)}
            <p style={{color:"#b9b9b9",fontSize:11.5,margin:"11px 3px 0"}}>Required approvals still apply.</p>
            {ruleHint&&<p role="status" style={{color:"#ddd",fontSize:11.5,margin:"9px 3px 0"}}>{ruleHint}</p>}
        </>}
    </section>
}


const settingsPages: Record<string,{title?:string; note?:string; meter?:[string,string,number]; rows:([string,(string|null)?,string?,string?])[]}[]> = {"Usage & credits":[{"title":"Sample usage","meter":["Credits used","24 of 100",24],"rows":[["Griffin","8 cr"],["Workforce","16 cr"],["Local runs","No provider credits"],["Review usage by task"]]}],"Notifications":[{"note":"Choose what Griffin tells you about.","rows":[["Approval requests","In app"],["Task updates","In app"],["Blockers","In app"],["Browser sign-in","In app"],["Low credits","In app"]]}],"Virtual Computer":[{"title":"Workforce computer","rows":[["Speaker’s Main Computer",null,"Shared by regular Neurons"],["Open Virtual Monitor",null,"Viewer link deferred"]]},{"title":"Other environments","rows":[["Griffin’s Computer"],["Browser sessions",null,"2 isolated sessions"]]},{"rows":[["Disk space","Not connected"],["Last snapshot","None"],["Reset computer","Unavailable","Requires a saved snapshot. Recent changes may be lost.","danger"]]}],"Safety & permissions":[{"title":"Agent access","rows":[["Approval rules"],["Computer permissions"],["Browser sign-ins"]]},{"title":"Oversight","rows":[["Activity log"],["Emergency stop",null,"Stop active runs.","danger"]]}],"Security & Passcode":[{"title":"App lock","rows":[["Griffin passcode","Not set","Locks this app on this device."]]},{"title":"Account sign-in","rows":[["Passkeys"],["Two-factor authentication"],["Recovery options"]]},{"title":"Sessions","rows":[["Active sessions"],["Security history"]]},{"title":"Advanced","rows":[["Lockdown mode"]]}],"Storage":[{"title":"Sample usage","note":"6.4 GB used","rows":[["Local models","3.1 GB"],["Memory Vault","1.5 GB"],["Outputs & downloads","1.2 GB"],["Temporary workspaces","0.6 GB"]]}],"Data controls":[{"title":"Chat history","rows":[["Archived chats"],["Archive all chats"]]},{"title":"Workspace data","rows":[["Export my data"],["Apps with access"]]},{"rows":[["Delete all chats",null,"Confirmation required","danger"]]}]}
const secondaryText:React.CSSProperties={display:"block",fontSize:11.5,color:"#bdbdbd",lineHeight:1.4,marginTop:3}
const panelRow:React.CSSProperties={display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,minHeight:39,padding:"7px 10px",boxSizing:"border-box",fontSize:13}
const voiceSelectStyle:React.CSSProperties={maxWidth:"54%",color:"#e8e8e8",background:"#222",border:"1px solid #3b3b3b",borderRadius:8,font:"inherit",fontSize:12,padding:"4px 5px"}
function VoiceSettings({enabled}:{enabled:boolean}){
    const [mode,setMode]=React.useState("Push to talk")
    const [background,setBackground]=React.useState(false)
    const [wake,setWake]=React.useState(false)
    const tab=enabled?0:-1
    const pick=(label:string,values:string[],first=false)=><label style={{...panelRow,borderTop:first?undefined:"1px solid #303030"}}>{label}<select aria-label={label} tabIndex={tab} style={voiceSelectStyle}>{values.map(x=><option key={x}>{x}</option>)}</select></label>
    const header=(v:string)=><h3 style={{margin:"0 2px 5px",color:"#c8c8c8",fontSize:12,fontWeight:650}}>{v}</h3>
    const flip=(label:string,value:boolean,setValue:(v:boolean)=>void,first:boolean)=><button type="button" role="switch" aria-checked={value} aria-label={label} tabIndex={tab} onClick={()=>setValue(!value)} style={{...button,...panelRow,textAlign:"left",borderTop:first?undefined:"1px solid #303030"}}>{label}<span aria-hidden="true" style={{width:30,height:17,borderRadius:12,background:value?"#4e9ef7":"#505050",display:"flex",justifyContent:value?"flex-end":"flex-start",padding:2,boxSizing:"border-box"}}><span style={{height:13,width:13,borderRadius:"50%",background:"#fff"}}/></span></button>
    return <>
        <section>{header("Voice & Live Voice")}<div style={groupStyle}>
            {pick("Griffin’s voice",["British"],true)}
            {pick("Voice model",["Auto"])}
            {pick("Language",["Auto","English"])}
            {pick("Speed",["Normal","Slower","Faster"])}
        </div><span style={{...secondaryText,margin:"5px 2px 0"}}>Model selection applies to Voice and Live Voice.</span></section>
        <section>{header("Speaking mode")}<div style={groupStyle}>{["Push to talk","Hands-free"].map((x,i)=><button type="button" key={x} onClick={()=>setMode(x)} aria-pressed={mode===x} tabIndex={tab} style={{...button,...panelRow,textAlign:"left",borderTop:i?"1px solid #303030":undefined}}><span>{x}<span style={secondaryText}>{i?"Talk freely during a live session.":"Hold to speak. Release to send."}</span></span><span aria-hidden="true" style={{color:"#72b4ff",fontWeight:700}}>{mode===x?"✓":""}</span></button>)}</div></section>
        <section>{header("Audio devices")}<div style={groupStyle}>
            {pick("Microphone",["System default"],true)}
            {pick("Speaker output",["System default"])}
        </div></section>
        <section>{header("Dictation & activation")}<div style={groupStyle}>
            {pick("Dictation language",["Auto","English"],true)}
            <div style={{...panelRow,borderTop:"1px solid #303030"}}>Pronunciation dictionary<span aria-hidden="true" style={{color:"#aaa"}}>{settingIcon("Next",12)}</span></div>
            {flip("Hey Griffin",wake,setWake,false)}
            {flip("Background conversations",background,setBackground,false)}
        </div></section>
    </>
}
function UsageStorage({storageFirst}:{storageFirst:boolean}){
    const area=React.useRef<HTMLDivElement>(null), cloud=React.useRef<HTMLElement>(null)
    React.useEffect(()=>{if(storageFirst&&area.current&&cloud.current)area.current.scrollTop=cloud.current.offsetTop-12},[storageFirst])
    const bar=(label:string,value:number)=><div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} style={{height:8,background:"#444",borderRadius:20,marginTop:8,overflow:"hidden"}}><div style={{height:"100%",width:value+"%",background:"#1595f4",borderRadius:20}}/></div>
    const heading=(label:string)=><h3 style={{fontSize:13.5,color:"#c8c8c8",margin:"0 2px 7px",fontWeight:660}}>{label}</h3>
    const pair=(a:string,b:string,divided=false)=><div style={{...panelRow,borderTop:divided?"1px solid #363636":undefined}}><span>{a}</span><span style={{color:"#c5c5c5",whiteSpace:"nowrap"}}>{b}</span></div>
    return <div ref={area} aria-label="Usage & storage" style={{position:"relative",minHeight:0,flex:"1 1 0",overflowY:"auto",scrollbarWidth:"none",overscrollBehavior:"contain",padding:"5px 13px 14px",boxSizing:"border-box"}}>
        <section style={{marginBottom:16}}>{heading("Agentic usage limit")}<div style={groupStyle}>
            {[["5-hour usage",100],["Weekly usage",99]].map(([label,value],i)=><div key={label} style={{padding:"11px 10px",borderTop:i?"1px solid #363636":undefined}}>
                <div style={{display:"flex",justifyContent:"space-between",gap:6,fontSize:12.5}}><span>{label}</span><span style={{color:"#c9c9c9"}}>{value}% remaining</span></div>
                {bar(String(label)+" remaining",Number(value))}{i===1&&<span style={{...secondaryText,marginTop:7}}>Resets Thu at 4:53 AM</span>}
            </div>)}
        </div></section>
        <section ref={cloud} aria-label="Cloud storage" style={{marginBottom:16}}>{heading("Cloud storage")}
            <div style={{padding:"1px 2px 10px",fontSize:13}}>4.32 GB of 10 GB used{bar("Cloud storage used",43.2)}</div>
            <div style={groupStyle}>{pair("Documents","3.25 GB")}{pair("Images","1.07 GB",true)}</div>
        </section>
        <section style={{marginBottom:16}}>{heading("Usage resets")}<div style={groupStyle}>{pair("Full reset","Weekly + 5 hr")}</div></section>
        <section>{heading("Credits")}<div style={groupStyle}>{pair("Credits remaining","0 credits")}</div>
            <button type="button" disabled title="Purchases are not connected" style={{...button,...groupStyle,...panelRow,marginTop:8,width:"100%",textAlign:"left",color:"#eee",cursor:"default"}}>Buy credits<span aria-hidden="true" style={{color:"#aaa"}}>{settingIcon("Next",12)}</span></button>
        </section>
    </div>
}
function SettingsSubpage({page,enabled}:{page:string;enabled:boolean}){
    const groups=settingsPages[page]
    return <section aria-label={page+" preview"} style={{flex:"1 1 0",minHeight:0,overflowY:"auto",overscrollBehavior:"contain",scrollbarWidth:"none",padding:"5px 14px 12px",display:"flex",flexDirection:"column",gap:12}}>
        {page==="Voice" ? <VoiceSettings enabled={enabled}/> : groups ? groups.map((group,i)=><section key={i}>
            {group.title&&<h3 style={{margin:"0 2px 5px",color:"#c8c8c8",fontSize:12,fontWeight:650}}>{group.title}</h3>}
            {group.note&&<p style={{margin:"0 2px 6px",color:"#d4d4d4",fontSize:12.5}}>{group.note}</p>}
            <div style={groupStyle}>
              {group.meter&&<div style={{padding:"10px 10px 12px",borderBottom:"1px solid #303030"}}>
                <div style={{display:"flex",justifyContent:"space-between",fontSize:13,marginBottom:8}}><span>{group.meter[0]}</span><span>{group.meter[1]}</span></div>
                <div role="progressbar" aria-label="Sample credits used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={group.meter[2]} style={{height:5,background:"#4a4a4a",borderRadius:8}}><div style={{height:"100%",width:group.meter[2]+"%",background:"#57a6ef",borderRadius:8}}/></div>
              </div>}
              {group.rows.map(([name,value,description,kind],j)=><div key={name} style={{...panelRow,borderTop:j?"1px solid #303030":undefined,color:kind==="danger"?"#f59898":"#f2f2f2"}}>
                <span style={{minWidth:0}}>{name}{description&&<span style={secondaryText}>{description}</span>}</span>
                {value?<span style={{fontSize:11,color:"#bbb",textAlign:"right",maxWidth:"42%"}}>{value}</span>:<span aria-hidden="true" style={{flexShrink:0,color:"#aaa"}}>{settingIcon("Next",12)}</span>}
              </div>)}
            </div>
        </section>):<div style={{...groupStyle,padding:12,fontSize:13}}>Coming later<span style={secondaryText}>This section is a placeholder for the demo.</span></div>}
        {(groups||page==="Voice")&&<p style={{...secondaryText,margin:"0 2px"}}>Demo preview · No settings are saved.</p>}
    </section>
}

/**
 * @framerSupportedLayoutWidth any
 * @framerSupportedLayoutHeight any
 * @framerIntrinsicWidth 1672
 * @framerIntrinsicHeight 908
 */
export default function GriffinGlassMenu({style, previewOpen = false, blur = 13, workforceLink, workforceView, inspectWorkforce = false, inspectSettings = false, inspectCustomize = "Off", inspectSettingsPage = "Off"}: Props) {
    const [override, setOverride] = React.useState<boolean | null>(null)
    const [query, setQuery] = React.useState("")
    const [settings,setSettings] = React.useState(inspectSettings || inspectCustomize !== "Off" || inspectSettingsPage !== "Off")
    const [settingsPage,setSettingsPage] = React.useState<string|null>(inspectSettingsPage === "Off" ? null : inspectSettingsPage)
    const [customize,setCustomize] = React.useState(inspectCustomize !== "Off")
    const [customizeTab,setCustomizeTab] = React.useState<CustomizeTab>(inspectCustomize === "Rules" ? "Rules" : "Personality")
    const [settingsInfo,setSettingsInfo] = React.useState(false)
    const settingsTrigger = React.useRef<HTMLButtonElement>(null)
    const settingsBack = React.useRef<HTMLButtonElement>(null)
    const [workforceOpen, setWorkforceOpen] = React.useState(false)
    const [workforceVisited, setWorkforceVisited] = React.useState(false)
    const [monitorOpen, setMonitorOpen] = React.useState(false)
    const monitorLauncher = React.useRef<HTMLButtonElement>(null)
    const openMonitor = () => setMonitorOpen(true)
    const closeMonitor = () => {setMonitorOpen(false);window.requestAnimationFrame(()=>monitorLauncher.current?.focus())}
    const workforce = React.Children.toArray(workforceView)
    const [reduced, setReduced] = React.useState(false)
    const trigger = React.useRef<HTMLButtonElement>(null)
    const closeButton = React.useRef<HTMLButtonElement>(null)
    const drawer = React.useRef<HTMLElement>(null)
    const search = React.useRef<HTMLInputElement>(null)
    const id = React.useId()
    const open = override ?? previewOpen
    const filtering = query.trim().length > 0
    React.useEffect(() => {
        const m = window.matchMedia("(prefers-reduced-motion: reduce)")
        const sync = () => setReduced(m.matches)
        sync()
        m.addEventListener("change",sync)
        return () => m.removeEventListener("change",sync)
    },[])
    const close = React.useCallback(() => {
        setOverride(false)
        setQuery("")
        setSettings(false)
        setSettingsInfo(false)
        setCustomize(false)
        setSettingsPage(null)
        window.requestAnimationFrame(() => trigger.current?.focus())
    },[])
    React.useEffect(() => {
        if (!open) return
        const timer = override === null ? null : window.setTimeout(() => closeButton.current?.focus(), reduced ? 0 : 260)
        const keyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape") { e.preventDefault(); close(); return }
            if (e.key !== "Tab") return
            const buttons = [...(drawer.current?.querySelectorAll<HTMLElement>("input, a[href], button:not(:disabled):not([aria-disabled=true])") ?? [])]
            const first = buttons[0], last = buttons[buttons.length - 1]
            if (e.shiftKey && (document.activeElement === first || !drawer.current?.contains(document.activeElement))) { e.preventDefault(); last?.focus() }
            else if (!e.shiftKey && (document.activeElement === last || !drawer.current?.contains(document.activeElement))) { e.preventDefault(); first?.focus() }
        }
        window.addEventListener("keydown",keyDown)
        return () => { if (timer !== null) window.clearTimeout(timer); window.removeEventListener("keydown",keyDown) }
    },[open, override, reduced, close])
    React.useEffect(() => {
        if (!workforceOpen) return
        const back = (e: KeyboardEvent) => {
            if (e.key !== "Escape" || e.defaultPrevented) return
            setWorkforceOpen(false)
            window.requestAnimationFrame(() => trigger.current?.focus())
        }
        window.addEventListener("keydown", back)
        return () => window.removeEventListener("keydown", back)
    }, [workforceOpen])
    const openWorkforce = (e: React.MouseEvent<HTMLButtonElement>) => {
        if (!open || !workforce.length || e.button !== 0 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
        e.preventDefault()
        setQuery("")
        setOverride(false)
        setWorkforceVisited(true)
        setWorkforceOpen(true)
    }
    const returnFromSettings = () => {setSettings(false); setSettingsInfo(false); setCustomize(false); setSettingsPage(null); window.requestAnimationFrame(()=>settingsTrigger.current?.focus())}
    const openCustomize = () => {setCustomize(true);setCustomizeTab("Personality");setSettingsInfo(false);window.requestAnimationFrame(()=>settingsBack.current?.focus())}
    const openSettingsPage = (page:string) => {setSettingsPage(page);setSettingsInfo(false); window.requestAnimationFrame(()=>settingsBack.current?.focus())}
    const toggleSettings = () => {
        if (settings) {returnFromSettings(); return}
        setSettings(true); window.requestAnimationFrame(()=>settingsBack.current?.focus())
    }
    const goHome = () => {setMonitorOpen(false);setWorkforceOpen(false);close()}
    const startNew = () => {window.dispatchEvent(new Event("griffin-preview-new-chat"));goHome()}
    const motion = (v: string) => reduced ? "none" : v
    const tab = open ? 0 : -1
    const matches = [...pinned, ...chats].filter(x => x.toLowerCase().includes(query.trim().toLowerCase()))
    const hit = (label: string, x: number, y: number, w: number, h: number, onClick?: () => void) =>
        <button key={label} type="button" aria-label={label} aria-disabled={!onClick || undefined} tabIndex={!onClick ? -1 : tab} onClick={onClick}
            title={onClick ? undefined : label + " (visual preview)"} style={{ ...button, cursor: onClick ? "pointer" : "default",
                position: "absolute", left: x, top: y, width: w, height: h, borderRadius: 8 }} />
    const showingWorkforce = Boolean((workforceOpen || (inspectWorkforce && override === null)) && workforce.length)
    const showingUsage = settingsPage === "Usage & credits" || settingsPage === "Storage"

    return <div style={{ width:"100%", height:"100%", ...style, pointerEvents:"none", fontFamily:"Inter, system-ui, sans-serif" }}>
        <div style={{ position:"absolute", inset:"32px 0 0 0", isolation:"isolate", pointerEvents:"none",display:showingWorkforce||monitorOpen?"none":undefined }}>
            {!open&&<button ref={monitorLauncher} type="button" aria-label="Open Virtual Monitor" title="Open Virtual Monitor" onClick={openMonitor} style={{...button,position:"absolute",top:9,left:"91.7%",width:"4.35%",minWidth:38,height:51,padding:0,borderRadius:21,cursor:"pointer",pointerEvents:"auto"}}/>}
            <button ref={trigger} type="button" aria-label="Open Griffin sidebar" aria-controls={id} aria-expanded={open} tabIndex={open ? -1 : 0}
                onClick={() => setOverride(true)} style={{ ...button, position:"absolute", top:12, left:15, width:44, height:44,
                    borderRadius:10, pointerEvents:open ? "none" : "auto" }} />
            <div aria-hidden="true" onClick={open ? close : undefined} style={{
                position:"absolute", inset:0, pointerEvents:open ? "auto" : "none", visibility:open ? "visible" : "hidden",
                background:open ? "rgba(0,0,0,.23)" : "rgba(0,0,0,0)",
                backdropFilter:open ? "blur(" + blur + "px)" : "blur(0px)", WebkitBackdropFilter:open ? "blur(" + blur + "px)" : "blur(0px)",
                transition:motion(open ? "backdrop-filter .55s " + ease + ",background .55s " + ease :
                    "backdrop-filter .8s " + ease + " .30s,background .8s " + ease + " .30s,visibility 0s linear 1.1s"),
            }} />
            <aside ref={drawer} id={id} role="dialog" aria-label={settings?"Griffin Settings":"Griffin sidebar"} aria-modal={open || undefined} aria-hidden={!open}
                style={{ position:"absolute", inset:"0 auto 0 0", width:292, maxWidth:"calc(100% - 20px)", overflow:"hidden",
                    display:"flex", flexDirection:"column", color:"#ececec", pointerEvents:open ? "auto" : "none",
                    visibility:open ? "visible" : "hidden", transition:motion(open ? "none" : "visibility 0s linear 1.1s") }}>
                <div aria-hidden="true" style={{position:"absolute", inset:0, background:"#151515", opacity:open ? 1 : 0,
                    transition:motion(open ? "opacity .55s " + ease : "opacity .8s " + ease + " .30s")}} />
                <div style={{position:"relative", display:"flex", flexDirection:"column", flex:"1 1 0", minHeight:0,
                    opacity:open ? 1 : 0, transform:open ? "translateX(0)" : "translateX(-100%)",
                    transition:motion(open ? "transform .70s " + ease + " .20s,opacity .64s " + ease + " .22s" :
                        "transform .75s " + ease + " .25s,opacity .73s " + ease + " .25s")}}>

                    {settings ? <>
                      <div aria-label="Settings header" style={{height:62,flexShrink:0,padding:"0 14px",display:"grid",gridTemplateColumns:"35px 1fr 35px",alignItems:"center",gap:8}}>
                        <button ref={settingsBack} type="button" onClick={customize?()=>setCustomize(false):settingsPage?()=>setSettingsPage(null):returnFromSettings} aria-label={customize||settingsPage?"Back to Settings":"Back to sidebar"} tabIndex={tab} style={settingsRound}>{settingIcon("Back",18)}</button>
                        <h2 style={{fontSize:customize||settingsPage?15.5:17,fontWeight:680,textAlign:"center",margin:0}}>{customize?"Customize Griffin":showingUsage?"Usage & storage":settingsPage??"Settings"}</h2>
                        {customize ? <button type="button" aria-label="Done" tabIndex={tab} style={settingsRound} onClick={()=>setCustomize(false)}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m5 12 5 5L19 7"/></svg></button> : settingsPage ? <span aria-hidden="true"/> : <button type="button" onClick={()=>setSettingsInfo(info=>!info)} aria-label="Settings information" aria-expanded={settingsInfo} tabIndex={tab} style={settingsRound}>{settingIcon("Info",20)}</button>}
                      </div>
                      {customize?<CustomizeRows active={customizeTab} setActive={setCustomizeTab} enabled={open}/>:showingUsage?<UsageStorage key={settingsPage} storageFirst={settingsPage==="Storage"}/>:settingsPage?<SettingsSubpage key={settingsPage} page={settingsPage} enabled={open}/>:<SettingsRows info={settingsInfo} onCustomize={openCustomize} onPage={openSettingsPage} enabled={open}/> }
                    </> : <>
                    <div style={{position:"relative", height:76, flexShrink:0}}>
                        <div aria-hidden="true" style={{position:"absolute",top:19,left:17,width:216,height:38,border:"1px solid #5d5d5d",borderRadius:20,boxSizing:"border-box"}}>{icon("Search",18,{position:"absolute",top:9,left:12})}</div>
                        <input ref={search} aria-label="Search chats" placeholder="Search" value={query} onChange={e => setQuery(e.target.value)} tabIndex={tab}
                            style={{position:"absolute", top:25, left:55, height:26, width:165, background:"transparent",
                                color:"#f3f3f3", border:0, outlineOffset:2, borderRadius:5, font:"16px Inter, system-ui", padding:"0 8px", boxSizing:"border-box"}} />
                        <button type="button" ref={closeButton} aria-label="Collapse Griffin sidebar" title="Collapse sidebar" onClick={close} tabIndex={tab}
                            style={{...button, position:"absolute", left:237, top:15, width:40, height:42, borderRadius:8, display:"grid", placeItems:"center",color:"#ebebeb"}}>
                            <svg aria-hidden="true" width="24" height="20" viewBox="0 0 24 20" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round"><path d="M10 5h10M10 10h10M10 15h10M7 6.5 3.5 10 7 13.5"/></svg>
                        </button>
                    </div>
                    <nav aria-label="Workspace and conversations" style={{position:"relative", overflowY:"auto", overflowX:"hidden", minHeight:0, flex:"1 1 0", overscrollBehavior:"contain", scrollbarWidth:"none"}}>
                        <div style={{position:"relative",height:filtering ? 260 : 264}}>
                            {main.map((label,i) => label === "Workforce" ? null : <div key={label} style={{position:"absolute",left:20,top:2+i*51,height:49,display:"flex",alignItems:"center",gap:15,color:"#f4f4f4",fontSize:20,fontWeight:650}}>{icon(label,27)}<span>{label}</span></div>)}
                            {main.map((s,i) => s === "Workforce" ? (workforce.length ? <button key={s} type="button" onClick={openWorkforce} tabIndex={tab} style={{...button,display:"flex",alignItems:"center",gap:15,color:"#f4f4f4",fontSize:20,fontWeight:650,textDecoration:"none",position:"absolute",left:13,paddingLeft:7,top:2+51*i,width:"calc(100% - 26px)",height:49,borderRadius:8,pointerEvents:open?"auto":"none"}}>{icon(s,27)}<span>{s}</span></button> : <a key={s} href={workforceLink || "/workforce"} tabIndex={tab} style={{...button,display:"flex",alignItems:"center",gap:15,color:"#f4f4f4",fontSize:20,fontWeight:650,textDecoration:"none",position:"absolute",left:13,paddingLeft:7,top:2+51*i,width:"calc(100% - 26px)",height:49,borderRadius:8,pointerEvents:open?"auto":"none"}}>{icon(s,27)}<span>{s}</span></a>) : hit(s, 13, 2 + 51*i, 264, 49, s === "Home" ? close : undefined))}
                        </div>
                        {!filtering && <div style={{padding:"19px 25px 30px",boxSizing:"border-box",fontSize:14,lineHeight:"20px"}}>
                            <strong style={{display:"block",marginBottom:8}}>Pinned</strong>
                            <ul style={{margin:0,padding:0,listStyle:"none"}}>
                                {pinned.map(s => <li key={s} style={{minHeight:35,display:"flex",alignItems:"center"}}>{s}</li>)}
                            </ul>
                            <div style={{minHeight:35,display:"flex",alignItems:"center",color:"#aeb0b1"}}>See all</div>
                            <strong style={{display:"block",marginTop:23,marginBottom:8}}>Recents</strong>
                            <ul style={{margin:0,padding:0,listStyle:"none"}}>
                                {chats.map(s => <li key={s} style={{minHeight:35,display:"flex",alignItems:"center"}}>{s}</li>)}
                            </ul>
                        </div>}
                        {filtering && <div style={{padding:"12px 22px",fontSize:14,background:"rgba(23,23,23,.91)"}}><strong>Search results</strong>
                            {matches.length ? matches.map(s => <div key={s} style={{padding:"8px 0"}}>{s}</div>) : <p>No matching chats</p>}</div>}
                    </nav>
                    </>}
                </div>
                <div style={{position:"relative", height:76, flexShrink:0, opacity:open ? 1 : 0,
                    pointerEvents:open ? "auto" : "none", transition:motion(open ? "opacity .60s " + ease + " 1.35s" : "opacity .15s ease")}}>

                    <div style={{position:"absolute",inset:"10px 14px auto",height:43,display:"flex",alignItems:"center",gap:12}}>
                        <div style={{minWidth:0,flex:"1 1 0",height:43,display:"grid",gridTemplateColumns:"1.45fr .85fr .85fr .85fr",alignItems:"stretch",padding:2,border:"1px solid #4b4b4b",borderRadius:24,boxSizing:"border-box",background:"linear-gradient(178deg,rgba(255,255,255,.22) 0%,rgba(255,255,255,.07) 14%,rgba(5,5,5,.22) 50%,rgba(255,255,255,.08) 100%), #1a1a1a",boxShadow:"inset 0 1px 3px #ffffff35,inset 0 -1px 5px #ffffff19",backdropFilter:"blur(10px)"}}>
                            <button type="button" aria-label="New chat" tabIndex={tab} onClick={startNew} style={{...button,display:"flex",alignItems:"center",justifyContent:"center",gap:7,fontSize:14,fontWeight:700,color:"#f5f5f5",borderRadius:20}}>{icon("New",17)}New</button>
                            <button type="button" aria-label="Home" title="Return to Griffin chat" tabIndex={tab} onClick={goHome} style={{...button,display:"grid",placeItems:"center",color:"#f5f5f5",borderRadius:20}}>{icon("Home",20)}</button>
                            <button type="button" aria-label="Virtual Computer" title="Open Virtual Monitor" tabIndex={tab} onClick={openMonitor} style={{...button,display:"grid",placeItems:"center",cursor:"pointer",color:"#f5f5f5"}}>{icon("VM",20)}</button>
                            <button ref={settingsTrigger} type="button" aria-label="Settings" aria-pressed={settings} tabIndex={tab} onClick={toggleSettings} style={{...button,display:"grid",placeItems:"center",borderRadius:20,color:"#f5f5f5",background:settings?"rgba(255,255,255,.07)":"transparent"}}>{icon("Settings",19)}</button>
                        </div>
                        <button type="button" aria-label="Account" aria-disabled="true" tabIndex={-1} style={{...button,flex:"0 0 37px",height:37,borderRadius:"50%",background:"#5b6874",display:"grid",placeItems:"center",fontSize:20,color:"#fff",cursor:"default"}}>M</button>
                    </div>
                </div>
            </aside>
        </div>
        {(workforceVisited||inspectWorkforce)&&workforce.length>0&&<div aria-label="Workforce" style={{...style,position:"absolute",inset:0,width:"100%",height:"100%",background:"#000",overflow:"hidden",pointerEvents:"auto",display:showingWorkforce&&!monitorOpen?undefined:"none"}}><style>{".griffin-workforce-slot > * { width:100% !important; height:100% !important; position:relative !important; inset:auto !important; }"}</style><GriffinNavigation.Provider value={{home:goHome,newChat:startNew}}><div className="griffin-workforce-slot" style={{position:"absolute",inset:0}}>{workforce}</div></GriffinNavigation.Provider></div>}
        {monitorOpen&&<div aria-label="Virtual Monitor view" style={{...style,position:"absolute",inset:0,width:"100%",height:"100%",background:"#000",overflow:"hidden",pointerEvents:"auto"}}><SpeakerChatReference virtualMonitor onExitMonitor={closeMonitor}/></div>}
    </div>
}
addPropertyControls(GriffinGlassMenu,{
    workforceView:{type:ControlType.ComponentInstance,title:"Workforce preview"},
    inspectWorkforce:{type:ControlType.Boolean,title:"Inspect Workforce",defaultValue:false,hidden:()=>true},
    workforceLink:{type:ControlType.Link,title:"Workforce page"},
    inspectCustomize:{type:ControlType.Enum,options:["Off","Personality","Rules"],defaultValue:"Off",hidden:()=>true},
    inspectSettingsPage:{type:ControlType.String,title:"Inspect Settings page",defaultValue:"Off",hidden:()=>true},
    inspectSettings:{type:ControlType.Boolean,title:"Inspect Settings",defaultValue:false,hidden:()=>true},
    previewOpen:{type:ControlType.Boolean,title:"Start open",defaultValue:false},
    blur:{type:ControlType.Number,title:"Blur",defaultValue:13,min:0,max:28,unit:"px"},
})
