import React, { useState } from 'react';
import { X, Plus, Package, Edit2, Check, Trash2 } from 'lucide-react';
import { formatCurrency, formatPercent } from '../utils/calculations';

export default function ProductCatalogModal({
  isOpen,
  onClose,
  products,
  onSaveProduct,
  onDeleteProduct
}) {
  const [editingId, setEditingId] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [isAdding, setIsAdding] = useState(false);
  const [newProduct, setNewProduct] = useState({
    name: '',
    sku: '',
    sourcing_cost: '',
    cod_price: '',
    prepaid_price: '',
    cod_del_rate: '70',
    prepaid_del_rate: '100'
  });

  if (!isOpen) return null;

  const startEdit = (p) => {
    setEditingId(p.id);
    setEditForm({ ...p });
  };

  const saveEdit = async () => {
    if (!editingId) return;
    await onSaveProduct(editingId, editForm);
    setEditingId(null);
  };

  const handleAddNew = async (e) => {
    e.preventDefault();
    if (!newProduct.name || !newProduct.sku) return;
    await onSaveProduct(null, newProduct);
    setNewProduct({
      name: '',
      sku: '',
      sourcing_cost: '',
      cod_price: '',
      prepaid_price: '',
      cod_del_rate: '70',
      prepaid_del_rate: '100'
    });
    setIsAdding(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fadeIn">
      <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-4xl overflow-hidden shadow-2xl flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="p-5 border-b border-slate-800 flex items-center justify-between bg-slate-900/90">
          <div className="flex items-center space-x-3">
            <div className="h-9 w-9 rounded-xl bg-amber-500/10 text-amber-400 flex items-center justify-center border border-amber-500/20">
              <Package className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white">Product SKU Catalog & Unit Economics</h2>
              <p className="text-xs text-slate-400">Configure default sourcing, selling prices, and baseline delivery rates</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          
          {/* Add Product Button */}
          <div className="flex justify-between items-center">
            <span className="text-xs text-slate-400">
              Configured Catalog ({products.length} Products)
            </span>
            {!isAdding && (
              <button
                onClick={() => setIsAdding(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 border border-amber-500/30 rounded-lg text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                Add New Product
              </button>
            )}
          </div>

          {/* Add Product Form */}
          {isAdding && (
            <form onSubmit={handleAddNew} className="p-4 bg-slate-950 rounded-xl border border-amber-500/30 space-y-4">
              <div className="flex justify-between items-center">
                <h4 className="text-xs font-bold text-amber-400 uppercase tracking-wider">New Product Configuration</h4>
                <button
                  type="button"
                  onClick={() => setIsAdding(false)}
                  className="text-xs text-slate-400 hover:text-slate-200"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block text-slate-400 mb-1">Product Name</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. Resistance Bands"
                    value={newProduct.name}
                    onChange={(e) => setNewProduct({ ...newProduct, name: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">SKU (Shiprocket)</label>
                  <input
                    type="text"
                    required
                    placeholder="e.g. RBAND-01"
                    value={newProduct.sku}
                    onChange={(e) => setNewProduct({ ...newProduct, sku: e.target.value.toUpperCase() })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Sourcing Cost (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="150.00"
                    value={newProduct.sourcing_cost}
                    onChange={(e) => setNewProduct({ ...newProduct, sourcing_cost: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">COD Price (₹)</label>
                  <input
                    type="number"
                    step="1"
                    required
                    placeholder="799.00"
                    value={newProduct.cod_price}
                    onChange={(e) => setNewProduct({ ...newProduct, cod_price: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Prepaid Price (₹)</label>
                  <input
                    type="number"
                    step="1"
                    required
                    placeholder="699.00"
                    value={newProduct.prepaid_price}
                    onChange={(e) => setNewProduct({ ...newProduct, prepaid_price: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Default COD Del Rate %</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    max="100"
                    value={newProduct.cod_del_rate}
                    onChange={(e) => setNewProduct({ ...newProduct, cod_del_rate: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Default Prepaid Del Rate %</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    max="100"
                    value={newProduct.prepaid_del_rate}
                    onChange={(e) => setNewProduct({ ...newProduct, prepaid_del_rate: e.target.value })}
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-200 font-mono"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="submit"
                    className="w-full py-1.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold rounded-lg"
                  >
                    Save Product
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Products Table */}
          <div className="border border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-slate-950 text-slate-400 uppercase font-semibold text-[11px] border-b border-slate-800">
                <tr>
                  <th className="py-3 px-4">Product Name</th>
                  <th className="py-3 px-3">SKU</th>
                  <th className="py-3 px-3 text-right">Sourcing</th>
                  <th className="py-3 px-3 text-right">COD Price</th>
                  <th className="py-3 px-3 text-right">Prepaid Price</th>
                  <th className="py-3 px-3 text-right">COD Del %</th>
                  <th className="py-3 px-3 text-right">Prepaid Del %</th>
                  <th className="py-3 px-3 text-center">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800 font-mono">
                {products.map((p) => {
                  const isEditing = editingId === p.id;
                  return (
                    <tr key={p.id} className="hover:bg-slate-800/40 transition-colors">
                      
                      {/* Name */}
                      <td className="py-3 px-4 font-sans font-medium text-slate-200">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editForm.name}
                            onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs w-full"
                          />
                        ) : (
                          p.name
                        )}
                      </td>

                      {/* SKU */}
                      <td className="py-3 px-3 text-amber-400">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editForm.sku}
                            onChange={(e) => setEditForm({ ...editForm, sku: e.target.value.toUpperCase() })}
                            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs w-full font-mono"
                          />
                        ) : (
                          p.sku
                        )}
                      </td>

                      {/* Sourcing */}
                      <td className="py-3 px-3 text-right text-slate-300">
                        {isEditing ? (
                          <input
                            type="number"
                            step="0.1"
                            value={editForm.sourcing_cost}
                            onChange={(e) => setEditForm({ ...editForm, sourcing_cost: parseFloat(e.target.value) || 0 })}
                            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs w-20 text-right font-mono"
                          />
                        ) : (
                          formatCurrency(p.sourcing_cost)
                        )}
                      </td>

                      {/* COD Price */}
                      <td className="py-3 px-3 text-right text-slate-300">
                        {isEditing ? (
                          <input
                            type="number"
                            step="1"
                            value={editForm.cod_price}
                            onChange={(e) => setEditForm({ ...editForm, cod_price: parseFloat(e.target.value) || 0 })}
                            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs w-20 text-right font-mono"
                          />
                        ) : (
                          formatCurrency(p.cod_price, false)
                        )}
                      </td>

                      {/* Prepaid Price */}
                      <td className="py-3 px-3 text-right text-slate-300">
                        {isEditing ? (
                          <input
                            type="number"
                            step="1"
                            value={editForm.prepaid_price}
                            onChange={(e) => setEditForm({ ...editForm, prepaid_price: parseFloat(e.target.value) || 0 })}
                            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs w-20 text-right font-mono"
                          />
                        ) : (
                          formatCurrency(p.prepaid_price, false)
                        )}
                      </td>

                      {/* COD Del Rate */}
                      <td className="py-3 px-3 text-right text-indigo-300">
                        {isEditing ? (
                          <input
                            type="number"
                            step="1"
                            value={editForm.cod_del_rate}
                            onChange={(e) => setEditForm({ ...editForm, cod_del_rate: parseFloat(e.target.value) || 0 })}
                            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs w-16 text-right font-mono"
                          />
                        ) : (
                          formatPercent(p.cod_del_rate)
                        )}
                      </td>

                      {/* Prepaid Del Rate */}
                      <td className="py-3 px-3 text-right text-indigo-300">
                        {isEditing ? (
                          <input
                            type="number"
                            step="1"
                            value={editForm.prepaid_del_rate}
                            onChange={(e) => setEditForm({ ...editForm, prepaid_del_rate: parseFloat(e.target.value) || 0 })}
                            className="bg-slate-950 border border-slate-700 rounded px-2 py-1 text-xs w-16 text-right font-mono"
                          />
                        ) : (
                          formatPercent(p.prepaid_del_rate)
                        )}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-3 text-center">
                        <div className="flex items-center justify-center space-x-1.5">
                          {isEditing ? (
                            <button
                              onClick={saveEdit}
                              className="p-1 text-emerald-400 hover:bg-emerald-950 rounded"
                              title="Save changes"
                            >
                              <Check className="h-4 w-4" />
                            </button>
                          ) : (
                            <button
                              onClick={() => startEdit(p)}
                              className="p-1 text-slate-400 hover:text-amber-400 rounded"
                              title="Edit product"
                            >
                              <Edit2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            onClick={() => onDeleteProduct(p.id)}
                            className="p-1 text-slate-400 hover:text-rose-400 rounded"
                            title="Delete product"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>

                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-800 bg-slate-950/60 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
}
