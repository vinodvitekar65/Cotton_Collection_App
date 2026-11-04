import assert from 'node:assert/strict';
import test from 'node:test';
import * as XLSX from 'xlsx';

test('creates a portable Excel report workbook in base64 form',()=>{
  const rows=[{Date:'2026-11-04',Labourer:'Ramesh','Cotton kg':2.5,'Earnings ₹':25}];
  const book=XLSX.utils.book_new();XLSX.utils.book_append_sheet(book,XLSX.utils.json_to_sheet(rows),'Report');
  const bytes=XLSX.write(book,{type:'base64',bookType:'xlsx'});
  const decoded=XLSX.read(bytes,{type:'base64'});
  assert.deepEqual(XLSX.utils.sheet_to_json(decoded.Sheets.Report),rows);
});
