import React, { useState } from 'react';
import { ChevronDown, ChevronUp, ChevronsUpDown, Search } from 'lucide-react';

export default function DataTable({
  columns,
  data = [],
  keyField = 'id',
  searchPlaceholder = 'Search records...',
  searchField = null,
  emptyMessage = 'No records found for this period.',
  pageSize = 15,
  showSearch = false,
  className = '',
  isLoading = false
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [sortField, setSortField] = useState(null);
  const [sortDirection, setSortDirection] = useState('asc'); // 'asc' | 'desc'
  const [currentPage, setCurrentPage] = useState(1);

  // Filter data
  const filteredData = data.filter(item => {
    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    if (searchField && item[searchField]) {
      return String(item[searchField]).toLowerCase().includes(term);
    }
    return Object.values(item).some(val => 
      val !== null && val !== undefined && String(val).toLowerCase().includes(term)
    );
  });

  // Sort data
  const sortedData = [...filteredData].sort((a, b) => {
    if (!sortField) return 0;
    const valA = a[sortField];
    const valB = b[sortField];

    if (valA === valB) return 0;
    if (valA === null || valA === undefined) return 1;
    if (valB === null || valB === undefined) return -1;

    let res = 0;
    if (typeof valA === 'number' && typeof valB === 'number') {
      res = valA - valB;
    } else {
      res = String(valA).localeCompare(String(valB));
    }
    return sortDirection === 'asc' ? res : -res;
  });

  // Pagination
  const totalPages = Math.ceil(sortedData.length / pageSize) || 1;
  const paginatedData = sortedData.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  const handleSort = (field) => {
    if (sortField === field) {
      if (sortDirection === 'asc') setSortDirection('desc');
      else {
        setSortField(null);
        setSortDirection('asc');
      }
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  return (
    <div className={`flex flex-col space-y-3.5 ${className}`}>
      {/* Table search toolbar */}
      {showSearch && (
        <div className="flex items-center justify-between gap-4">
          <div className="relative max-w-sm w-full">
            <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }}
              placeholder={searchPlaceholder}
              className="gp-input pl-10 w-full"
            />
          </div>
          <div className="text-xs text-[var(--text-muted)] font-mono font-medium">
            {sortedData.length} records
          </div>
        </div>
      )}

      {/* Table Container */}
      <div className="overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xs">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="border-b border-[var(--border)] bg-[var(--surface-subtle)]/70">
              {columns.map(col => {
                const isSortable = col.sortable !== false && col.accessor;
                const isCurrentSort = sortField === col.accessor;

                return (
                  <th
                    key={col.header || col.accessor}
                    onClick={() => isSortable && handleSort(col.accessor)}
                    className={`py-3.5 px-4 font-bold text-[var(--text-secondary)] uppercase tracking-wider text-[11px] whitespace-nowrap ${
                      isSortable ? 'cursor-pointer select-none hover:text-[var(--text-primary)]' : ''
                    } ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'} ${
                      col.sticky === 'right' ? 'sticky right-0 bg-[var(--surface-subtle)] shadow-[-6px_0_10px_-2px_rgba(0,0,0,0.15)] z-20' : ''
                    } ${col.headerClassName || ''}`}
                  >
                    <div className={`inline-flex items-center gap-1.5 ${
                      col.align === 'right' ? 'justify-end' : col.align === 'center' ? 'justify-center' : 'justify-start'
                    }`}>
                      <span>{col.header}</span>
                      {isSortable && (
                        <span className="text-[var(--text-muted)]">
                          {isCurrentSort ? (
                            sortDirection === 'asc' ? <ChevronUp className="w-3.5 h-3.5 text-[var(--brand-primary)] dark:text-emerald-400" /> : <ChevronDown className="w-3.5 h-3.5 text-[var(--brand-primary)] dark:text-emerald-400" />
                          ) : (
                            <ChevronsUpDown className="w-3 h-3 opacity-40" />
                          )}
                        </span>
                      )}
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, r) => (
                <tr key={`loading-row-${r}`}>
                  {columns.map((col, c) => (
                    <td
                      key={col.header || col.accessor || c}
                      className={`py-4 px-4 ${col.align === 'right' ? 'text-right' : col.align === 'center' ? 'text-center' : 'text-left'}`}
                    >
                      <div
                        className="h-3.5 bg-[var(--surface-subtle)] rounded-md animate-pulse inline-block"
                        style={{ width: `${Math.floor(45 + ((r * 13 + c * 29) % 45))}%`, minWidth: '40px' }}
                      />
                    </td>
                  ))}
                </tr>
              ))
            ) : paginatedData.length > 0 ? (
              paginatedData.map((row, idx) => (
                <tr 
                  key={row[keyField] || idx} 
                  className="hover:bg-[var(--hover)] transition-colors duration-100 group"
                >
                  {columns.map(col => {
                    const content = col.render ? col.render(row) : (col.accessor ? row[col.accessor] : null);
                    return (
                      <td
                        key={col.header || col.accessor}
                        className={`py-3.5 px-4 text-[var(--text-primary)] ${
                          col.align === 'right' ? 'text-right tabular-nums' : col.align === 'center' ? 'text-center' : 'text-left'
                        } ${
                          col.sticky === 'right' ? 'sticky right-0 bg-[var(--surface)] group-hover:bg-[var(--hover)] shadow-[-6px_0_10px_-2px_rgba(0,0,0,0.15)] z-10' : ''
                        } ${col.cellClassName || ''}`}
                      >
                        {content !== null && content !== undefined ? content : <span className="text-[var(--text-muted)]">—</span>}
                      </td>
                    );
                  })}
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={columns.length} className="py-12 px-4 text-center">
                  <div className="flex flex-col items-center justify-center space-y-2 text-[var(--text-muted)]">
                    <Search className="w-8 h-8 opacity-30 stroke-1" />
                    <p className="text-sm font-medium">{emptyMessage}</p>
                    {searchTerm && (
                      <button
                        onClick={() => setSearchTerm('')}
                        className="text-xs text-[var(--brand-primary)] dark:text-emerald-400 font-bold hover:underline mt-1"
                      >
                        Clear search filters
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between px-2 pt-1 text-xs text-[var(--text-muted)]">
          <div className="font-mono font-medium">
            Showing {(currentPage - 1) * pageSize + 1} to {Math.min(currentPage * pageSize, sortedData.length)} of {sortedData.length} entries
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setCurrentPage(p => Math.max(p - 1, 1))}
              disabled={currentPage === 1}
              className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] disabled:opacity-40 disabled:pointer-events-none transition font-medium"
            >
              Previous
            </button>
            <div className="flex items-center gap-1">
              {Array.from({ length: Math.min(totalPages, 5) }).map((_, i) => {
                const pageNum = i + 1;
                const isActive = currentPage === pageNum;
                return (
                  <button
                    key={pageNum}
                    onClick={() => setCurrentPage(pageNum)}
                    className={`w-7 h-7 rounded-xl text-xs font-bold transition flex items-center justify-center ${
                      isActive
                        ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] border border-[var(--border)]'
                    }`}
                  >
                    {pageNum}
                  </button>
                );
              })}
              {totalPages > 5 && <span className="px-1 text-[var(--text-muted)]">...</span>}
            </div>
            <button
              onClick={() => setCurrentPage(p => Math.min(p + 1, totalPages))}
              disabled={currentPage === totalPages}
              className="px-3 py-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--hover)] disabled:opacity-40 disabled:pointer-events-none transition font-medium"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
