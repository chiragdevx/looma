import React, { useState, useEffect } from 'react';
import { X, Plus, Calendar, Layers } from 'lucide-react';

export default function NewRowModal({
  isOpen,
  onClose,
  products,
  onAddRow
}) {
  const [form, setForm] = useState({
    date: new Date().toISOString().split('T')[0],
    product_id: '',
    payment_mode: 'COD',
    spent_base: '',
    orders: '',
    del_rate: '',
    notes: ''
  });

  useEffect(() => {
    if (products && products.length && !form.product_id) {
      const p = products[0];
      setForm(prev => ({
        ...prev,
        product_id: p.id,
        del_rate: prev.payment_mode === 'COD' ? p.cod_del_rate : p.prepaid_del_rate
      }));
    }
  }, [products]);

  if (!isOpen) return null;

  const handleProductChange = (productId) => {
    const p = products.find(prod => prod.id === productId);
    setForm({
      ...form,
      product_id: productId,
      del_rate: p ? (form.payment_mode === 'COD' ? p.cod_del_rate : p.prepaid_del_rate) : form.del_rate
    });
  };

  const handleModeChange = (mode) => {
    const p = products.find(prod => prod.id === form.product_id);
    setForm({
      ...form,
      payment_mode: mode,
      del_rate: p ? (mode === 'COD' ? p.cod_del_rate : p.prepaid_del_rate) : form.del_rate
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.product_id || !form.date) return;
    await onAddRow(form);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fadeIn">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md overflow-hidden shadow-2xl flex flex-col">
        
        {/* Header */}
        <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center space-x-3">
            <div className="h-9 w-9 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center border border-amber-500/20">
              <Plus className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Add New Tracking Record</h2>
              <p className="text-xs text-slate-400">Record a new daily campaign entry</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-4 text-xs">
          
          <div>
            <label className="block text-slate-300 font-medium mb-1">Date</label>
            <input
              type="date"
              required
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
            />
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">Product</label>
            <select
              required
              value={form.product_id}
              onChange={(e) => handleProductChange(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
            >
              {products.map(p => (
                <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">Payment Mode</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleModeChange('COD')}
                className={`py-2 rounded-lg font-semibold border text-center transition-all ${
                  form.payment_mode === 'COD'
                    ? 'bg-amber-500/20 border-amber-500/40 text-amber-400'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                COD
              </button>
              <button
                type="button"
                onClick={() => handleModeChange('Prepaid')}
                className={`py-2 rounded-lg font-semibold border text-center transition-all ${
                  form.payment_mode === 'Prepaid'
                    ? 'bg-blue-500/20 border-blue-500/40 text-blue-400'
                    : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                Prepaid
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 font-medium mb-1">Base Spent (₹)</label>
              <input
                type="number"
                step="10"
                required
                placeholder="2500"
                value={form.spent_base}
                onChange={(e) => setForm({ ...form, spent_base: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-mono"
              />
            </div>
            <div>
              <label className="block text-slate-300 font-medium mb-1">Orders Dispatched</label>
              <input
                type="number"
                step="1"
                min="0"
                required
                placeholder="15"
                value={form.orders}
                onChange={(e) => setForm({ ...form, orders: e.target.value })}
                className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">Delivery Rate (%)</label>
            <input
              type="number"
              step="0.5"
              min="0"
              max="100"
              value={form.del_rate}
              onChange={(e) => setForm({ ...form, del_rate: e.target.value })}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-200 font-mono"
            />
          </div>

          <div>
            <label className="block text-slate-300 font-medium mb-1">Campaign Notes</label>
            <input
              type="text"
              placeholder="e.g. Meta Ads Advantage+ Shopping"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full bg-slate-950 border border-slate-700 rounded-lg px-3 py-2 text-slate-200"
            />
          </div>

          <div className="pt-3 border-t border-slate-800 flex justify-end space-x-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold rounded-lg shadow-md shadow-amber-500/20"
            >
              Create Row
            </button>
          </div>

        </form>

      </div>
    </div>
  );
}
