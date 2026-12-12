import * as XLSX from 'xlsx';

/**
 * Downloads data as a standard CSV file
 */
export function exportToCsv(rows, filename = 'D2C_PL_Intelligence_Export.csv') {
  if (!rows || !rows.length) return;

  const worksheet = XLSX.utils.json_to_sheet(rows);
  const csvOutput = XLSX.utils.sheet_to_csv(worksheet);
  
  const blob = new Blob([csvOutput], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * Downloads data as a styled Excel (.xlsx) workbook
 */
export function exportToExcel(rows, filename = 'D2C_PL_Intelligence_Export.xlsx') {
  if (!rows || !rows.length) return;

  const worksheet = XLSX.utils.json_to_sheet(rows);

  // Auto column widths
  const keys = Object.keys(rows[0] || {});
  worksheet['!cols'] = keys.map(k => ({ wch: Math.max(k.length + 4, 14) }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'P&L Model');

  XLSX.writeFile(workbook, filename);
}

/**
 * Parses an uploaded CSV/Excel file into rows
 */
export function parseImportFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const data = new Uint8Array(e.target.result);
        const workbook = XLSX.read(data, { type: 'array' });
        const firstSheetName = workbook.SheetNames[0];
        const worksheet = workbook.Sheets[firstSheetName];
        const json = XLSX.utils.sheet_to_json(worksheet);
        resolve(json);
      } catch (err) {
        reject(err);
      }
    };
    reader.onerror = (err) => reject(err);
    reader.readAsArrayBuffer(file);
  });
}
