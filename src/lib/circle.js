const CIRCLE_APP_ID = import.meta.env.VITE_CIRCLE_APP_ID?.trim() || ''

let sdkInstance
let circleSdkPromise

async function loadCircleSdkClass() {
  if (!circleSdkPromise) {
    circleSdkPromise = import('@circle-fin/w3s-pw-web-sdk')
      .then((module) => module.W3SSdk)
      .catch((error) => {
        circleSdkPromise = null
        throw new Error(
          error instanceof Error
            ? `Failed to load Circle Web SDK: ${error.message}`
            : 'Failed to load Circle Web SDK.',
        )
      })
  }

  return circleSdkPromise
}

function getCircleTheme() {
  // Cinematic gradient design, Ocean Solitude. The app is dark-only,
  // so the Circle sheet always uses the dark palette.
  return {
    backdrop: '#07111f',
    backdropOpacity: 0.82,
    bg: '#0d1b2e',
    textMain: '#eaf3f5',
    textMain2: '#c8d8e0',
    textAuxiliary: '#9db8c6',
    textAuxiliary2: '#7d99a8',
    textPlaceholder: '#7d99a8',
    divider: 'rgba(234, 243, 245, 0.16)',
    interactiveBg: '#12263d',
    inputBg: '#0a1828',
    inputText: '#eaf3f5',
    inputBorderFocused: '#78b0be',
    mainBtnBg: '#eaf3f5',
    mainBtnBgOnHover: '#cfe0e6',
    mainBtnText: '#07111f',
    secondBtnBorder: 'rgba(234, 243, 245, 0.28)',
    secondBtnBgOnHover: '#12263d',
    secondBtnText: '#eaf3f5',
    titleGradients: ['#78b0be', '#244a73'],
  }
}

export function hasCircleAppId() {
  return Boolean(CIRCLE_APP_ID)
}

export function getCircleAppId() {
  return CIRCLE_APP_ID
}

export async function getCircleSdk({ theme, onLoginComplete, onResendOtpEmail }) {
  const W3SSdk = await loadCircleSdkClass()
  const configs = CIRCLE_APP_ID
    ? { appSettings: { appId: CIRCLE_APP_ID } }
    : undefined

  if (!sdkInstance) {
    sdkInstance = new W3SSdk(configs, onLoginComplete)
  } else {
    sdkInstance.updateConfigs(configs, onLoginComplete)
  }

  sdkInstance.setThemeColor(getCircleTheme(theme))

  if (onResendOtpEmail) {
    sdkInstance.setOnResendOtpEmail(onResendOtpEmail)
  }

  return sdkInstance
}

export async function postCircleAction(action, payload = {}) {
  const response = await fetch('/api/circle', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      action,
      ...payload,
    }),
  })

  const data = await response.json().catch(() => ({}))

  if (!response.ok) {
    throw new Error(data.error || 'Circle request failed')
  }

  return data
}

export function pickArcWallet(wallets = []) {
  return wallets.find((wallet) => wallet.blockchain === 'ARC-TESTNET') || wallets[0] || null
}

export function pickUsdcBalance(balancePayload) {
  const tokenBalances = balancePayload?.tokenBalances || balancePayload?.balances || []
  return tokenBalances.find((item) => item.token?.symbol === 'USDC' || item.symbol === 'USDC') || null
}
