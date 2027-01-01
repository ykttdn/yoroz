// Kept apart from validators.ts, which builds its Zod schemas on import, so the app's form can share these limits
// without bundling Zod
export const MAX_AMOUNT = 1_000_000
export const MAX_MEMO_LENGTH = 200
export const MAX_CATEGORY_NAME_LENGTH = 30
export const MAX_WALLET_NAME_LENGTH = 30
export const MAX_PAYPAY_IMPORT_COUNT = 2000
export const PAYPAY_TRANSACTION_ID_PATTERN = /^(?!-+$)[A-Za-z0-9_#-]{1,100}$/
