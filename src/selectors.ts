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

export const COMMON = {
  successBanner: 'ul.success',
  validationBanner: 'ul.validation li', // red banner, e.g. "Authentication Number must be 12 characters"
  validationText: /^Please (enter|select) /,
} as const;
