// All selectors, mapped from the live site (see docs/PLAN.md section 5 and docs/SELECTORS_LOG.md).

export const LOGIN = {
  form: '#userLogin',
  userId: '#userLogin_userId',
  password: '#userLogin_password',
  submit: '#userLogin input[type=image]',
} as const;

// Menu clicks that create the iWrite session and open the COC page (see docs/SELECTORS_LOG.md).
export const MENU = {
  iInsureIWrite: '#iim001_1_m', // on /iInsure/index.action
  iWriteCoc: 'a[href*="/iWrite/coc/createNewCocPolicy"]', // on /iWrite/main; not "COC Module" (CSV export)
} as const;

export const HEADER = {
  form: '#cocHeaderForm',
  branchCode: '#branchCode',
  prodcode: '#prodcode',
  polno: '#polno',
  accountType: '#accountType',
  inceptionMonth: '#cocHeaderForm_inceptionMonth',
  inceptionDay: '#cocHeaderForm_inceptionDay',
  inceptionYear: '#cocHeaderForm_inceptionYear',
  paymentPlan: '#cocHeaderForm_policy_paymentPlan',
  expiryMonth: '#cocHeaderForm_expiryMonth',
  expiryDay: '#cocHeaderForm_expiryDay',
  expiryYear: '#cocHeaderForm_expiryYear',
  masterClient: '#masterClient',
  assuredName1: '#pol_assuredName1',
  assuredName2: '#pol_assuredName2',
  address1: '#cocHeaderForm_client_address1',
  address2: '#cocHeaderForm_client_address2',
  province: '#province',
  postal: '#postal',
  contactType: '#cocHeaderForm_contactType',
  contactNumber: '#contactNumber',
  email: '#email',
  agentCode: '#agentCode',
  agentName: '#agentName',
  getAgent: '#getAgent',
  next: '#cocHeaderForm_0',
  agentDialog: {
    root: '#getAgentDialog',
    branch: '#branch_agent',
    agentType: '#agentType',
    category: '#category_agent',
    search: '#searchField_agent',
    submit: '#getAgentDialog input[value="Submit"]',
    results: '#agentListResult',
    resultRows: '#agentListResult #agtlist tbody tr', // cell 0 = agent no, 1 = name
  },
} as const;

export const DETAILS = {
  panel: '#policyDetails',
  form: '#carDetailsForm',
  polno: '#policyDetails #polno',
  grid: '#list',
  rows: '#list tbody tr',
  newBtn: '#new',
  fleetActive: '#fleet_active',
  fleetTerminated: '#fleet_terminated',
  fleetTotal: '#fleet_total',
  coverType: '#coverType_risk',
  manualCoc: '#manualCoc_risk',
  cocNumber: '#cocNumber_risk',
  authNumber: '#carDetailsForm_motor_motor_authNumber',
  assignee1: '#assignee1',
  assignee2: '#carDetailsForm_motor_motor_assignee2',
  plateNumber: '#plateNumber_risk',
  manufacturer: '#manufacturer_risk',
  makeModel: '#makeModel_risk',
  engineCapacity: '#engineCapacity',
  bodyType: '#bodyType_risk',
  color: '#vehicleColor_riskdetails',
  yearModel: '#yearModel_risk',
  seats: '#seats_risk',
  engineNumber: '#engineNumber_risk',
  vehicleType: '#carDetailsForm_motor_motor_vehicleType',
  chassisNumber: '#chassisNumber_risk',
  mvNumber: '#mvNumber_risk',
  addToList: '#add',
  cancel: '#cancel',
  totalAmount: '#carDetailsForm_motor_totalAmount',
  back: '#back',
  save: '#save',
  post: '#post',
} as const;

// AL/DS/SI authentication, on /iWrite/coc/viewRisk (docs/SELECTORS_LOG.md 2026-12-15). Only the PrimeOne dialog (AL) is mapped.
export const AUTH = {
  selectRadio: 'input.selected[name=selected]', // on viewPolicyDetails
  show: '#show',
  button: '#primeOneAuthenticateButton',
  dialog: '#primeOneAuthenticateDialog',
  regType: '#primeOneRegType',
  mvType: '#primeOneMvType',
  taxType: '#primeOneTaxType',
  mvPremType: '#primeOneMvPremType',
  confirmDialog: '#authConfirmationDialog', // opens after Submit whatever the result
  error: '#returnErrorMessage',
  flag: '#carDetailsForm_motor_motor_authFlag', // 'P' after a successful PrimeOne call
  update: '#update', // "Update to List" = Save
} as const;

export const COMMON = {
  successBanner: 'ul.success',
  overlay: '.ui-widget-overlay', // behind an open modal dialog; removed at once on close, before the fade-out
  validationBanner: 'ul.validation li', // red banner, e.g. "Authentication Number must be 12 characters"
  validationText: /^Please (enter|select) /,
} as const;

// COC Module (/iWrite/generateCsv). Search is AJAX (POST /iWrite/searchCoc); the page never reloads.
// Never use cancelCoc, spoilCoc or uploadAuth: out of scope (docs/PLAN_VERIFY_PRINT.md section 1).
export const COC_MODULE = {
  url: '/iWrite/generateCsv',
  menu: 'a[href="/iWrite/generateCsv"]',
  field: '#fieldToSearch', // value 'polno' = Policy Number
  filter: '#fieldFilter', // 'WO' W/O AUTHENTICATION, 'WA' W/ AUTHENTICATION
  value: '#searchValue', // disabled until field and filter are both set
  submit: '#iwr009_1_l',
  filterUsed: '#frmItems_buttontag', // hidden: WA/WO of the last search
  results: '#cocListResult',
  gridRows: '#cocListResult table#list tbody tr',
  noData: 'tr.nodata',
  rowCheckbox: 'input.policyClassId[name=objectId]',
  selectAll: '#selector',
  policyNumberId: '#policyNumberId', // hidden, filled by the row checkbox handler
  printCoc: '#printCocId',
  printDialog: '#printNoticeDialog',
  letterhead: '#letterheadValidation', // 'N' w/o Letter Head, 'Y' w/ Letter Head
  blankDates: '#dateValidation', // 'N' No, 'Y' Yes
  printForm: '#printCocForm', // POST /iWrite/printCoc, target=_blank
} as const;

// Grid cell positions in a COC Module result row.
export const COC_GRID = { checkbox: 0, branch: 1, prod: 2, polno: 3, loc: 4, risk: 5, cocNo: 6, authNo: 7, plate: 8 } as const;
