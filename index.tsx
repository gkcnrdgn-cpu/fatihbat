
import React, { useState, useMemo, useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { CreditCard, Transaction, SpendingCategory, Firm } from './types.ts';
import { GoogleGenAI } from '@google/genai';
import { exportToCSV } from './utils/export.ts';

/**
 * STORAGE CONSTANTS
 */
const STORAGE_KEY_CARDS = 'firmaasistan_v11_cards';
const STORAGE_KEY_TX = 'firmaasistan_v11_tx';
const STORAGE_KEY_FIRMS = 'firmaasistan_v11_firms';

const storage = {
  saveCards: (data: CreditCard[]) => localStorage.setItem(STORAGE_KEY_CARDS, JSON.stringify(data)),
  loadCards: (): CreditCard[] => JSON.parse(localStorage.getItem(STORAGE_KEY_CARDS) || '[]'),
  saveTx: (data: Transaction[]) => localStorage.setItem(STORAGE_KEY_TX, JSON.stringify(data)),
  loadTx: (): Transaction[] => JSON.parse(localStorage.getItem(STORAGE_KEY_TX) || '[]'),
  saveFirms: (data: Firm[]) => localStorage.setItem(STORAGE_KEY_FIRMS, JSON.stringify(data)),
  loadFirms: (): Firm[] => JSON.parse(localStorage.getItem(STORAGE_KEY_FIRMS) || '[]'),
};

const CATEGORIES: SpendingCategory[] = [
  'Tedarikçi', 'Vergi/Resmi Harç', 'Personel', 'Lojistik/Ulaşım', 'Ofis/Kira', 'Pazarlama', 'Yazılım/SaaS', 'Diğer'
];

/**
 * UI COMPONENTS
 */
const MainVisualButton = ({ title, value, icon, color, onClick, subtext, trend }: any) => (
  <button 
    onClick={onClick}
    className={`relative overflow-hidden w-full p-6 rounded-[2.5rem] text-left transition-all active:scale-[0.96] shadow-xl ${color} border border-white/10 group`}
  >
    <div className="relative z-10">
      <div className="flex justify-between items-start mb-4">
        <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-md flex items-center justify-center text-2xl shadow-inner group-hover:scale-110 transition-transform">
          {icon}
        </div>
        {trend && (
          <div className="px-3 py-1 bg-white/20 rounded-full text-[9px] font-black uppercase tracking-widest text-white/80 backdrop-blur-sm">
            {trend}
          </div>
        )}
      </div>
      <h3 className="text-[10px] font-black uppercase tracking-[0.15em] opacity-60 mb-1">{title}</h3>
      <p className="text-2xl font-black tracking-tighter leading-none">{value}</p>
      {subtext && <p className="text-[10px] font-bold opacity-40 mt-3 flex items-center gap-1.5">{subtext} ➔</p>}
    </div>
    <div className="absolute -right-6 -bottom-6 text-white/5 text-9xl font-black select-none pointer-events-none transform -rotate-12 group-hover:rotate-0 transition-transform duration-700">
      {icon}
    </div>
  </button>
);

const App = () => {
  const [tab, setTab] = useState<'home' | 'cards' | 'history' | 'firms'>('home');
  const [cards, setCards] = useState<CreditCard[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [firms, setFirms] = useState<Firm[]>([]);
  
  const [privacy, setPrivacy] = useState(false);
  const [modal, setModal] = useState<'card' | 'spend' | 'pay' | 'firm' | 'firm_pay' | null>(null);
  const [activeCardId, setActiveCardId] = useState<string | null>(null);
  const [activeFirmId, setActiveFirmId] = useState<string | null>(null);
  const [editingCard, setEditingCard] = useState<CreditCard | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAdvice, setAiAdvice] = useState<string | null>(null);

  useEffect(() => {
    setCards(storage.loadCards());
    setTransactions(storage.loadTx());
    setFirms(storage.loadFirms());
  }, []);

  useEffect(() => {
    storage.saveCards(cards);
    storage.saveTx(transactions);
    storage.saveFirms(firms);
  }, [cards, transactions, firms]);

  const stats = useMemo(() => {
    const totalLimit = cards.reduce((a, b) => a + b.totalLimit, 0);
    const totalUsed = cards.reduce((a, b) => a + b.usedAmount, 0);
    const totalFirmDebt = firms.reduce((a, b) => a + b.totalDebt, 0);

    const categoryDebts = CATEGORIES.map(cat => ({
      category: cat,
      amount: transactions.filter(t => t.type === 'spending' && t.category === cat).reduce((a, b) => a + b.amount, 0)
    })).filter(d => d.amount > 0).sort((a, b) => b.amount - a.amount);

    return { totalLimit, totalUsed, remaining: totalLimit - totalUsed, totalFirmDebt, categoryDebts };
  }, [cards, transactions, firms]);

  const format = (v: number) => privacy ? '••••' : new Intl.NumberFormat('tr-TR', { style: 'currency', currency: 'TRY' }).format(v);

  const getDaysUntilDue = (day: number) => {
    const today = new Date();
    const currentDay = today.getDate();
    if (currentDay <= day) return day - currentDay;
    const lastDayOfMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
    return (lastDayOfMonth - currentDay) + day;
  };

  const getAIAdvice = async () => {
    if (cards.length === 0) return;
    setAiLoading(true);
    try {
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY as string });
      const context = cards.map(c => `${c.cardName}: ${c.usedAmount}/${c.totalLimit}`).join(', ');
      const response = await ai.models.generateContent({
        model: 'gemini-3-flash-preview',
        contents: `Finansal analiz: Kart borcu ${stats.totalUsed} TL, Firma/Cari borcu ${stats.totalFirmDebt} TL. Kartlar: ${context}. CFO gibi 15 kelimelik net strateji ver.`,
      });
      setAiAdvice(response.text);
    } catch (e) {
      setAiAdvice("Cari borçlar ve limit kullanımınız dengeli. Ödeme günlerine odaklanın.");
    } finally {
      setAiLoading(false);
    }
  };

  const deleteTransaction = (id: string) => {
    if (!confirm('İşlemi silmek borç bakiyelerini de güncelleyecektir. Emin misiniz?')) return;
    const tx = transactions.find(t => t.id === id);
    if (!tx) return;

    // Kredi kartı borcunu geri al
    if (tx.cardId) {
        const amtChange = tx.type === 'spending' ? -tx.amount : tx.amount;
        setCards(prev => prev.map(c => c.id === tx.cardId ? { ...c, usedAmount: c.usedAmount + amtChange } : c));
    }

    // Firma borcunu geri al
    if (tx.firmId) {
        let firmAmtChange = 0;
        if (tx.type === 'spending') firmAmtChange = -tx.amount;
        if (tx.type === 'firm_settlement') firmAmtChange = tx.amount;
        setFirms(prev => prev.map(f => f.id === tx.firmId ? { ...f, totalDebt: f.totalDebt + firmAmtChange } : f));
    }

    setTransactions(prev => prev.filter(t => t.id !== id));
  };

  return (
    <div className="min-h-screen bg-[#F8F9FD] flex flex-col font-sans select-none max-w-lg mx-auto shadow-2xl overflow-hidden text-slate-900">
      
      {/* HEADER */}
      <header className="px-6 pt-10 pb-4 flex justify-between items-center bg-[#F8F9FD] sticky top-0 z-30">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-slate-900 rounded-2xl flex items-center justify-center shadow-2xl shadow-slate-200">
            <span className="text-white font-black text-xs">FA</span>
          </div>
          <div>
            <h1 className="text-sm font-black text-slate-900 tracking-tight leading-none uppercase">FirmaAsistan</h1>
            <p className="text-[10px] font-bold text-slate-400 mt-1 uppercase tracking-widest">Akıllı Cari & Kredi</p>
          </div>
        </div>
        <button onClick={() => setPrivacy(!privacy)} className="w-10 h-10 bg-white rounded-full border border-slate-100 flex items-center justify-center text-sm shadow-sm active:scale-90 transition-all">
          {privacy ? '🔒' : '🔓'}
        </button>
      </header>

      {/* MAIN CONTENT */}
      <main className="flex-1 px-6 pt-2 pb-24 overflow-y-auto no-scrollbar">
        
        {tab === 'home' && (
          <div className="space-y-6 animate-in fade-in slide-in-from-bottom-6 duration-700">
            {/* Top Overview Card */}
            <div className="bg-white p-8 rounded-[2.5rem] border border-slate-100 shadow-sm relative overflow-hidden">
               <div className="absolute -right-6 -top-6 w-32 h-32 bg-indigo-50 rounded-full blur-2xl opacity-50"></div>
               <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">Kullanılabilir Limit Gücü</p>
               <h2 className="text-3xl font-black text-slate-900 tracking-tighter mb-6">{format(stats.remaining)}</h2>
               <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mb-6">
                  <div className="h-full bg-indigo-600 transition-all duration-1000" style={{ width: `${cards.length > 0 ? (stats.remaining / stats.totalLimit) * 100 : 0}%` }}></div>
               </div>
               <div className="flex justify-between items-center text-[9px] font-black text-slate-400 uppercase tracking-[0.1em]">
                  <span>Kart Borcu: {format(stats.totalUsed)}</span>
                  <span className="text-indigo-600 font-black">Cari Borç: {format(stats.totalFirmDebt)}</span>
               </div>
            </div>

            {/* BIG VISUAL BUTTONS */}
            <div className="space-y-4">
               <MainVisualButton 
                 title="Firmalar & Cari"
                 value={format(stats.totalFirmDebt)}
                 icon="🏢"
                 color="bg-indigo-600 text-white"
                 subtext="Cari Hesaplar ve Borçlar"
                 trend={`${firms.length} Kayıt`}
                 onClick={() => setTab('firms')}
               />
               <div className="grid grid-cols-2 gap-4">
                 <MainVisualButton 
                   title="Kart Portföyü"
                   value={format(stats.totalUsed)}
                   icon="💳"
                   color="bg-slate-900 text-white"
                   subtext="Limit Yönetimi"
                   onClick={() => setTab('cards')}
                 />
                 <MainVisualButton 
                   title="AI Analiz"
                   value={aiLoading ? "..." : "Strateji"}
                   icon="✨"
                   color="bg-emerald-500 text-white"
                   subtext="CFO Görüşü"
                   onClick={getAIAdvice}
                 />
               </div>
            </div>

            {aiAdvice && (
              <div className="bg-emerald-50 p-6 rounded-[2rem] border border-emerald-100 shadow-sm animate-in zoom-in">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-lg">🤖</span>
                  <span className="text-[10px] font-black text-emerald-700 uppercase tracking-widest">CFO Önerisi</span>
                </div>
                <p className="text-xs font-bold text-slate-700 leading-relaxed italic">"{aiAdvice}"</p>
                <button onClick={() => setAiAdvice(null)} className="mt-3 text-[9px] font-black text-emerald-600 uppercase">Kapat</button>
              </div>
            )}

            {/* Son İşlemler */}
            <div className="pt-2">
              <div className="flex justify-between items-center px-1 mb-4">
                <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest">Son Hareketler</h3>
                <button onClick={() => setTab('history')} className="text-[10px] font-black text-indigo-600 px-3 py-1 bg-indigo-50 rounded-full">Tümü</button>
              </div>
              <div className="space-y-3">
                {transactions.slice(-4).reverse().map(t => (
                  <div key={t.id} className="bg-white p-4 rounded-3xl flex justify-between items-center shadow-sm border border-slate-50">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 bg-slate-50 rounded-2xl flex items-center justify-center text-base">
                        {t.type === 'spending' ? '💸' : t.type === 'firm_settlement' ? '🤝' : '💰'}
                      </div>
                      <div>
                        <p className="text-xs font-black text-slate-800 mb-0.5 leading-none">{t.description}</p>
                        <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                            {t.type === 'firm_settlement' ? 'Firma Ödemesi' : (t.category || 'Genel')}
                        </p>
                      </div>
                    </div>
                    <p className={`text-xs font-black ${t.type === 'spending' ? 'text-red-500' : 'text-emerald-500'}`}>
                      {t.type === 'spending' ? '-' : '+'}{format(t.amount)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {tab === 'firms' && (
          <div className="space-y-4 animate-in slide-in-from-bottom-8 duration-500">
            <div className="flex justify-between items-center mb-4 px-1">
               <h2 className="text-lg font-black text-slate-900 uppercase">Firma & Cari Listesi</h2>
               <button onClick={() => setModal('firm')} className="w-10 h-10 bg-slate-900 text-white rounded-2xl flex items-center justify-center text-xl shadow-xl shadow-slate-200 active:scale-90 transition-all">+</button>
            </div>
            {firms.map(f => (
              <div key={f.id} className="bg-white p-7 rounded-[2.5rem] border border-slate-100 shadow-sm relative group overflow-hidden">
                 <div className="flex justify-between items-start mb-6 relative z-10">
                    <div>
                        <p className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">Tedarikçi / Cari</p>
                        <h4 className="text-xl font-black text-slate-900 tracking-tight leading-none">{f.name}</h4>
                    </div>
                    <button onClick={() => { if(confirm('Firmayı silmek istiyor musunuz?')) setFirms(firms.filter(fi => fi.id !== f.id)); }} className="w-9 h-9 bg-red-50 text-red-400 rounded-2xl flex items-center justify-center text-xs opacity-0 group-hover:opacity-100 transition-all">🗑️</button>
                 </div>
                 <div className="mb-6">
                    <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Güncel Cari Borç</p>
                    <p className="text-2xl font-black text-slate-900 tracking-tight">{format(f.totalDebt)}</p>
                 </div>
                 <div className="flex gap-3">
                    <button onClick={() => { setActiveFirmId(f.id); setModal('firm_pay'); }} className="flex-1 py-4 bg-indigo-600 text-white rounded-[1.2rem] text-[10px] font-black uppercase tracking-widest active:scale-95 transition-transform shadow-lg shadow-indigo-100">Ödeme Yap</button>
                    <button onClick={() => { setActiveFirmId(f.id); setModal('spend'); }} className="flex-1 py-4 bg-slate-50 text-slate-600 rounded-[1.2rem] text-[10px] font-black uppercase tracking-widest active:scale-95 transition-transform">Borç Kaydı Gir</button>
                 </div>
              </div>
            ))}
            {firms.length === 0 && <div className="py-24 text-center opacity-20 text-[10px] font-black uppercase tracking-widest italic">Henüz Firma Tanımlanmadı</div>}
          </div>
        )}

        {tab === 'cards' && (
          <div className="space-y-4 animate-in slide-in-from-bottom-8 duration-500">
            <div className="flex justify-between items-center mb-4 px-1">
               <h2 className="text-lg font-black text-slate-900 uppercase">Kartlarım</h2>
               <button onClick={() => { setEditingCard(null); setModal('card'); }} className="w-10 h-10 bg-slate-900 text-white rounded-2xl flex items-center justify-center text-xl shadow-xl shadow-slate-200 active:scale-90 transition-all">+</button>
            </div>
            {cards.map(c => {
              const daysLeft = getDaysUntilDue(c.dueDay);
              return (
                <div key={c.id} className="bg-white p-7 rounded-[2.5rem] border border-slate-100 shadow-sm relative group overflow-hidden">
                   <div className="flex justify-between items-start mb-8 relative z-10">
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                           <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest">{c.bank}</span>
                           <span className={`text-[9px] font-black px-2 py-0.5 rounded-md ${daysLeft <= 5 ? 'bg-red-500 text-white animate-pulse' : 'bg-slate-100 text-slate-500'}`}>
                             {daysLeft === 0 ? 'SON GÜN' : `${daysLeft} GÜN KALDI`}
                           </span>
                        </div>
                        <h4 className="text-xl font-black text-slate-900 tracking-tight leading-none">{c.cardName}</h4>
                      </div>
                      <div className="flex gap-2">
                         <button onClick={() => { setEditingCard(c); setModal('card'); }} className="w-9 h-9 bg-slate-50 rounded-2xl flex items-center justify-center text-xs hover:bg-indigo-50 hover:text-indigo-600 transition-colors">✏️</button>
                         <button onClick={() => { if(confirm('Silinsin mi?')) setCards(cards.filter(card => card.id !== c.id)); }} className="w-9 h-9 bg-red-50 text-red-400 rounded-2xl flex items-center justify-center text-xs hover:bg-red-500 hover:text-white transition-all">🗑️</button>
                      </div>
                   </div>
                   <div className="grid grid-cols-2 gap-6 mb-8">
                      <div>
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Kart Borcu</p>
                        <p className="text-xl font-black text-red-500 tracking-tight">{format(c.usedAmount)}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest mb-1">Limit</p>
                        <p className="text-xl font-black text-slate-900 tracking-tight">{format(c.totalLimit)}</p>
                      </div>
                   </div>
                   <div className="flex gap-3">
                      <button onClick={() => { setActiveCardId(c.id); setModal('spend'); }} className="flex-1 py-4 bg-slate-900 text-white rounded-[1.2rem] text-[10px] font-black uppercase tracking-widest active:scale-95 transition-transform">Harcama Yap</button>
                      <button onClick={() => { setActiveCardId(c.id); setModal('pay'); }} className="flex-1 py-4 bg-emerald-50 text-emerald-700 rounded-[1.2rem] text-[10px] font-black uppercase tracking-widest active:scale-95 transition-transform">Banka Ödemesi</button>
                   </div>
                </div>
              );
            })}
          </div>
        )}

        {tab === 'history' && (
          <div className="space-y-4 animate-in slide-in-from-bottom-8 duration-500">
             <div className="flex justify-between items-center mb-4 px-1">
              <h2 className="text-lg font-black text-slate-900 uppercase">İşlem Geçmişi</h2>
              <button onClick={() => exportToCSV(transactions, cards)} className="text-[10px] font-black text-indigo-600 px-4 py-2 bg-indigo-50 rounded-full active:scale-90 transition-all uppercase tracking-widest">Dışa Aktar ↓</button>
            </div>
            {transactions.length > 0 ? [...transactions].reverse().map(t => (
              <div key={t.id} className="bg-white p-5 rounded-[1.5rem] flex justify-between items-center shadow-sm border border-slate-50 group">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-slate-50 rounded-2xl flex items-center justify-center text-xl">
                    {t.type === 'spending' ? '💸' : t.type === 'firm_settlement' ? '🤝' : '💰'}
                  </div>
                  <div>
                    <h4 className="text-sm font-black text-slate-800 leading-none mb-1">{t.description}</h4>
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">{t.category || (t.type === 'firm_settlement' ? 'Firma Cari' : 'Genel')}</span>
                      <span className="text-[9px] font-bold text-indigo-400 uppercase tracking-widest opacity-60">
                          {t.cardId && `• ${cards.find(c => c.id === t.cardId)?.cardName}`}
                          {t.firmId && ` • ${firms.find(f => f.id === t.firmId)?.name}`}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="text-right flex items-center gap-3">
                  <p className={`text-sm font-black ${t.type === 'spending' ? 'text-red-500' : 'text-emerald-500'}`}>
                    {t.type === 'spending' ? '-' : '+'}{format(t.amount)}
                  </p>
                  <button onClick={() => deleteTransaction(t.id)} className="opacity-0 group-hover:opacity-100 p-2 text-red-200 hover:text-red-500 transition-all">🗑️</button>
                </div>
              </div>
            )) : (
              <div className="py-24 text-center opacity-20 text-[10px] font-black uppercase tracking-widest">Kayıt Bulunmuyor</div>
            )}
          </div>
        )}
      </main>

      {/* MODALS */}

      {/* ADD FIRM MODAL */}
      {modal === 'firm' && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-md rounded-t-[3rem] p-8 pb-12 shadow-2xl animate-in slide-in-from-bottom-full duration-500">
            <div className="w-12 h-1.5 bg-slate-100 rounded-full mx-auto mb-10"></div>
            <h2 className="text-xl font-black text-slate-900 mb-8 uppercase text-center">Firma / Cari Tanımla</h2>
            <form onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              const newFirm: Firm = {
                id: crypto.randomUUID(),
                name: d.get('name') as string,
                totalDebt: Number(d.get('initialDebt')) || 0,
              };
              setFirms([...firms, newFirm]);
              setModal(null);
            }} className="space-y-4">
              <input name="name" placeholder="Firma Adı" className="w-full p-4.5 bg-slate-50 rounded-2xl border-none outline-none font-bold text-sm" required />
              <input name="initialDebt" type="number" placeholder="Mevcut Borç Bakiyesi (Opsiyonel)" className="w-full p-4.5 bg-slate-50 rounded-2xl border-none outline-none font-bold text-sm" />
              <div className="flex gap-3 pt-8">
                <button type="button" onClick={() => setModal(null)} className="flex-1 py-4.5 bg-slate-100 text-slate-500 rounded-2xl font-black text-[10px] uppercase tracking-widest">İptal</button>
                <button type="submit" className="flex-1 py-4.5 bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl">Kaydet</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SPENDING MODAL (CARD & FIRM CONNECTED) */}
      {modal === 'spend' && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-md rounded-t-[3rem] p-8 pb-12 shadow-2xl animate-in slide-in-from-bottom-full duration-500">
            <div className="w-12 h-1.5 bg-slate-100 rounded-full mx-auto mb-10"></div>
            <h2 className="text-xl font-black text-slate-900 mb-2 uppercase text-center">Harcama Kaydı</h2>
            <p className="text-[10px] font-black text-slate-400 text-center uppercase tracking-widest mb-8">Borç ve Harcama Girişi</p>
            <form onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              const amount = Number(d.get('amount'));
              const description = d.get('description') as string;
              const category = d.get('category') as SpendingCategory;
              const cardId = d.get('cardId') as string;
              const firmId = d.get('firmId') as string;

              if (amount <= 0) return alert('Geçerli bir tutar girin');

              // Kart borcunu artır
              if (cardId) {
                setCards(prev => prev.map(c => c.id === cardId ? { ...c, usedAmount: c.usedAmount + amount } : c));
              }

              // Firma borcunu artır
              if (firmId) {
                setFirms(prev => prev.map(f => f.id === firmId ? { ...f, totalDebt: f.totalDebt + amount } : f));
              }

              const newTx: Transaction = {
                id: crypto.randomUUID(),
                cardId: cardId || undefined,
                firmId: firmId || undefined,
                amount: amount,
                description: description,
                date: new Date().toISOString(),
                type: 'spending',
                category: category || 'Diğer'
              };
              setTransactions([...transactions, newTx]);
              setModal(null);
            }} className="space-y-4">
              <input name="amount" type="number" placeholder="Tutar ₺" className="w-full p-5 bg-slate-50 rounded-2xl border-none outline-none font-black text-2xl text-center" required autoFocus />
              <input name="description" placeholder="Harcama Açıklaması" className="w-full p-4.5 bg-slate-50 rounded-2xl border-none outline-none font-bold text-sm" required />
              
              <div className="grid grid-cols-2 gap-3">
                 <div>
                    <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest ml-2 mb-1 block">Ödeme Kaynağı</label>
                    <select name="cardId" defaultValue={activeCardId || ""} className="w-full p-4 bg-slate-50 rounded-2xl border-none outline-none font-bold text-xs">
                        <option value="">Nakit / Cari Borç</option>
                        {cards.map(c => <option key={c.id} value={c.id}>{c.cardName}</option>)}
                    </select>
                 </div>
                 <div>
                    <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest ml-2 mb-1 block">İlgili Firma</label>
                    <select name="firmId" defaultValue={activeFirmId || ""} className="w-full p-4 bg-slate-50 rounded-2xl border-none outline-none font-bold text-xs">
                        <option value="">Firma Yok</option>
                        {firms.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                    </select>
                 </div>
              </div>

              <select name="category" className="w-full p-4.5 bg-slate-50 rounded-2xl border-none outline-none font-bold text-sm">
                {CATEGORIES.map(c => <option key={c} value={c}>{c}</option>)}
              </select>

              <div className="flex gap-3 pt-8">
                <button type="button" onClick={() => setModal(null)} className="flex-1 py-4.5 bg-slate-100 text-slate-500 rounded-2xl font-black text-[10px] uppercase tracking-widest">Vazgeç</button>
                <button type="submit" className="flex-1 py-4.5 bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl">Kaydet</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* FIRM SETTLEMENT MODAL (PAYING A FIRM) */}
      {modal === 'firm_pay' && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-md rounded-t-[3rem] p-8 pb-12 shadow-2xl animate-in slide-in-from-bottom-full duration-500">
            <div className="w-12 h-1.5 bg-slate-100 rounded-full mx-auto mb-10"></div>
            <h2 className="text-xl font-black text-slate-900 mb-2 uppercase text-center">Firma Ödemesi</h2>
            <p className="text-[10px] font-black text-slate-400 text-center uppercase tracking-widest mb-8">Cari Borç Kapatma</p>
            <form onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              const amount = Number(d.get('amount'));
              const description = d.get('description') as string;
              const cardId = d.get('cardId') as string;
              const firmId = activeFirmId;

              if (amount <= 0) return alert('Geçerli bir tutar girin');

              // Firma borcunu düşür
              if (firmId) {
                setFirms(prev => prev.map(f => f.id === firmId ? { ...f, totalDebt: f.totalDebt - amount } : f));
              }

              // Eğer kartla ödendiyse kart borcunu artır
              if (cardId) {
                setCards(prev => prev.map(c => c.id === cardId ? { ...c, usedAmount: c.usedAmount + amount } : c));
              }

              const newTx: Transaction = {
                id: crypto.randomUUID(),
                cardId: cardId || undefined,
                firmId: firmId || undefined,
                amount: amount,
                description: description || 'Firma Ödemesi',
                date: new Date().toISOString(),
                type: 'firm_settlement',
                category: 'Tedarikçi'
              };
              setTransactions([...transactions, newTx]);
              setModal(null);
            }} className="space-y-4">
              <input name="amount" type="number" placeholder="Ödeme Tutarı ₺" className="w-full p-5 bg-slate-50 rounded-2xl border-none outline-none font-black text-2xl text-center" required autoFocus />
              <input name="description" placeholder="Ödeme Açıklaması" className="w-full p-4.5 bg-slate-50 rounded-2xl border-none outline-none font-bold text-sm" />
              
              <div>
                <label className="text-[9px] font-black text-slate-400 uppercase tracking-widest ml-2 mb-1 block">Nasıl Ödendi?</label>
                <select name="cardId" className="w-full p-4 bg-slate-50 rounded-2xl border-none outline-none font-bold text-xs">
                    <option value="">Nakit / Banka Havalesi</option>
                    {cards.map(c => <option key={c.id} value={c.id}>{c.cardName}</option>)}
                </select>
              </div>

              <div className="flex gap-3 pt-8">
                <button type="button" onClick={() => setModal(null)} className="flex-1 py-4.5 bg-slate-100 text-slate-500 rounded-2xl font-black text-[10px] uppercase tracking-widest">İptal</button>
                <button type="submit" className="flex-1 py-4.5 bg-indigo-600 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl shadow-indigo-100">Ödemeyi Kaydet</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BANK PAYMENT MODAL (CARD REPAYMENT) */}
      {modal === 'pay' && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-md rounded-t-[3rem] p-8 pb-12 shadow-2xl animate-in slide-in-from-bottom-full duration-500">
            <div className="w-12 h-1.5 bg-slate-100 rounded-full mx-auto mb-10"></div>
            <h2 className="text-xl font-black text-slate-900 mb-2 uppercase text-center">Banka Ödemesi</h2>
            <p className="text-[10px] font-black text-slate-400 text-center uppercase tracking-widest mb-8">Kart Borcu Kapatma</p>
            <form onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              const amount = Number(d.get('amount'));
              if (amount <= 0) return alert('Geçerli bir tutar girin');

              setCards(cards.map(c => c.id === activeCardId ? { ...c, usedAmount: c.usedAmount - amount } : c));
              const newTx: Transaction = {
                id: crypto.randomUUID(),
                cardId: activeCardId!,
                amount: amount,
                description: 'Kredi Kartı Ödemesi',
                date: new Date().toISOString(),
                type: 'payment',
                category: 'Diğer'
              };
              setTransactions([...transactions, newTx]);
              setModal(null);
            }} className="space-y-4">
              <input name="amount" type="number" placeholder="Ödeme Tutarı ₺" className="w-full p-5 bg-slate-50 rounded-2xl border-none outline-none font-black text-2xl text-center" required autoFocus />
              <div className="flex gap-3 pt-8">
                <button type="button" onClick={() => setModal(null)} className="flex-1 py-4.5 bg-slate-100 text-slate-500 rounded-2xl font-black text-[10px] uppercase tracking-widest">Vazgeç</button>
                <button type="submit" className="flex-1 py-4.5 bg-emerald-600 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl">Öde</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* CARD EDIT/ADD MODAL */}
      {modal === 'card' && (
        <div className="fixed inset-0 z-[100] flex items-end justify-center bg-slate-900/60 backdrop-blur-sm p-4 animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-md rounded-t-[3rem] p-8 pb-12 shadow-2xl animate-in slide-in-from-bottom-full duration-500">
            <div className="w-12 h-1.5 bg-slate-100 rounded-full mx-auto mb-10"></div>
            <h2 className="text-xl font-black text-slate-900 mb-8 uppercase text-center">{editingCard ? 'Kartı Güncelle' : 'Kart Tanımla'}</h2>
            <form onSubmit={(e) => {
              e.preventDefault();
              const d = new FormData(e.currentTarget);
              const cardData: CreditCard = {
                id: editingCard ? editingCard.id : crypto.randomUUID(),
                cardName: d.get('cardName') as string,
                bank: d.get('bank') as string,
                totalLimit: Number(d.get('totalLimit')),
                usedAmount: editingCard ? editingCard.usedAmount : (Number(d.get('usedAmount')) || 0),
                dueDay: Number(d.get('dueDay')),
                statementDay: 1
              };
              if (editingCard) {
                setCards(cards.map(c => c.id === editingCard.id ? cardData : c));
              } else {
                setCards([...cards, cardData]);
              }
              setModal(null);
            }} className="space-y-4">
              <input name="cardName" defaultValue={editingCard?.cardName} placeholder="Kart Adı" className="w-full p-4.5 bg-slate-50 rounded-2xl border-none outline-none font-bold text-sm" required />
              <input name="bank" defaultValue={editingCard?.bank} placeholder="Banka" className="w-full p-4.5 bg-slate-50 rounded-2xl border-none outline-none font-bold text-sm" required />
              <div className="grid grid-cols-2 gap-4">
                <input name="totalLimit" type="number" defaultValue={editingCard?.totalLimit} placeholder="Limit ₺" className="w-full p-4.5 bg-slate-50 rounded-2xl border-none outline-none font-bold text-sm" required />
                <input name="dueDay" type="number" min="1" max="31" defaultValue={editingCard?.dueDay || 15} placeholder="Ödeme Günü" className="w-full p-4.5 bg-slate-50 rounded-2xl border-none outline-none font-bold text-sm" required />
              </div>
              <div className="flex gap-3 pt-8">
                <button type="button" onClick={() => setModal(null)} className="flex-1 py-4.5 bg-slate-100 text-slate-500 rounded-2xl font-black text-[10px] uppercase tracking-widest">İptal</button>
                <button type="submit" className="flex-1 py-4.5 bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest shadow-xl">Kaydet</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* BOTTOM NAV */}
      <nav className="fixed bottom-0 left-0 right-0 max-w-lg mx-auto h-20 bg-white/95 backdrop-blur-xl border-t border-slate-100 flex justify-around items-center z-50 safe-area-bottom px-4">
        <button onClick={() => setTab('home')} className={`flex flex-col items-center gap-1.5 flex-1 transition-all ${tab === 'home' ? 'text-indigo-600' : 'text-slate-300'}`}>
          <div className={`text-xl ${tab === 'home' ? 'scale-110' : ''}`}>🏠</div>
          <span className="text-[7px] font-black uppercase tracking-widest">Genel</span>
        </button>
        <button onClick={() => setTab('firms')} className={`flex flex-col items-center gap-1.5 flex-1 transition-all ${tab === 'firms' ? 'text-indigo-600' : 'text-slate-300'}`}>
          <div className={`text-xl ${tab === 'firms' ? 'scale-110' : ''}`}>🏢</div>
          <span className="text-[7px] font-black uppercase tracking-widest">Firmalar</span>
        </button>
        <button onClick={() => setTab('cards')} className={`flex flex-col items-center gap-1.5 flex-1 transition-all ${tab === 'cards' ? 'text-indigo-600' : 'text-slate-300'}`}>
          <div className={`text-xl ${tab === 'cards' ? 'scale-110' : ''}`}>💳</div>
          <span className="text-[7px] font-black uppercase tracking-widest">Kartlar</span>
        </button>
        <button onClick={() => setTab('history')} className={`flex flex-col items-center gap-1.5 flex-1 transition-all ${tab === 'history' ? 'text-indigo-600' : 'text-slate-300'}`}>
          <div className={`text-xl ${tab === 'history' ? 'scale-110' : ''}`}>⚡</div>
          <span className="text-[7px] font-black uppercase tracking-widest">Geçmiş</span>
        </button>
      </nav>
    </div>
  );
};

const root = ReactDOM.createRoot(document.getElementById('root')!);
root.render(<App />);
