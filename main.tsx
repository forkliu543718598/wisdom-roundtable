import {createRoot} from 'react-dom/client';
import Roundtable from './apps/web/components/Roundtable.js';
import './base.css';
import './apps/web/app/roundtable.css';
createRoot(document.getElementById('root')!).render(<><div className="title"><span>ROUNDTABLE</span><h1>智慧圆桌</h1><p>独立作答，交换质疑，保留值得追问的分歧。</p></div><Roundtable/></>);
