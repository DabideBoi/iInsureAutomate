import writeExcelFile from 'write-excel-file/node';
import { COLUMNS, SHEET } from '../src/excel';

// Reference codes for the template users. Partial lists: the site's dropdowns are the source of truth.
const lists = [
  ['Field', 'Value', 'Meaning'],
  ['coverType', '06', 'CTPL + PL'], ['coverType', '07', 'CTPL only'],
  ['paymentPlan', 'E', 'Evenly'], ['paymentPlan', 'Q', 'Taxes on 1st'], ['paymentPlan', 'O', 'One-time'],
  ['engineCapacity', 'L', 'Low'], ['engineCapacity', 'M', 'Medium'], ['engineCapacity', 'H', 'High'],
  ['contactType', 'H', 'Home'], ['contactType', 'O', 'Office'], ['contactType', 'M', 'Mobile'],
  ['bodyType', '84', 'Hatchback'], ['bodyType', '203', 'Hybrid'], ['bodyType', '150', 'Sedan'], ['bodyType', '161', 'Sports car'],
  ['vehicleType', '1', 'Private'], ['vehicleType', '2', 'Commercial'], ['vehicleType', '18', 'Tricycle'], ['vehicleType', '88', 'Private'],
  ['authNo', '', 'Exactly 12 characters; leave BLANK for branches AL, DS, SI'],
  ['regType', 'N', 'New (AL/DS/SI only)'], ['regType', 'R', 'Renewal'],
  ['mvType', 'C', 'Car'], ['mvType', 'HB', 'Shuttle Bus'], ['mvType', 'LE', 'Light Electric Vehicle'], ['mvType', 'M', 'Motorcycle without Side Car'],
  ['mvType', 'MO', 'Mopeds (0-49 cc)'], ['mvType', 'MS', 'Motorcycle with Side Car'], ['mvType', 'NC', 'Non-Conventional MC (Car)'],
  ['mvType', 'NV', 'Non-Conventional MV (UV)'], ['mvType', 'OB', 'Tourist Bus'], ['mvType', 'SB', 'School Bus'], ['mvType', 'SV', 'Sports Utility Vehicle'],
  ['mvType', 'TB', 'Truck Bus'], ['mvType', 'TC', 'Tricycle'], ['mvType', 'TK', 'Truck'], ['mvType', 'TL', 'Trailer'], ['mvType', 'UV', 'Utility Vehicle'],
  ['taxType', '1', 'VAT'], ['taxType', '2', 'Non-VAT'], ['taxType', '3', 'Zero Rated'], ['taxType', '0', 'VAT Exempt'],
  ['mvPremType', '1', 'Private Cars (incl. jeeps, AUVs) - Php 560'], ['mvPremType', '2', 'Light Medium Trucks (Own Goods) up to 3,930 kgs - Php 610'],
  ['mvPremType', '3', 'Heavy Trucks (Own Goods), Private Buses over 3,930 kgs - Php 1200'], ['mvPremType', '4', 'AC and Tourists Cars - Php 740'],
  ['mvPremType', '5', 'Taxi, PUJ and Mini bus - Php 1100'], ['mvPremType', '6', 'PUB and Tourists Bus - Php 1450'],
  ['mvPremType', '7', 'Motorcycles/Tricycles/Trailers - Php 250'],
  ['inception / expiry', '', 'Optional. Use an Excel date, or leave blank'],
].map((r, n) => r.map((value) => ({ value, type: String, fontWeight: n === 0 ? ('bold' as const) : undefined })));

const header = COLUMNS.map((c) => ({ value: c, fontWeight: 'bold' as const }));

writeExcelFile([ // no top-level await: package is CommonJS
  { data: [header], sheet: SHEET },
  { data: lists, sheet: 'Lists' },
]).toFile('template/coc-template.xlsx');
