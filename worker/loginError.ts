export const LOGIN_ERROR_KINDS = ['cancelled', 'forbidden', 'failed'] as const

export type LoginErrorKind = typeof LOGIN_ERROR_KINDS[number]

export const loginErrorPath = (kind: LoginErrorKind) => `/login?error=${kind}`
