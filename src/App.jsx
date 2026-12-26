import { useEffect, useMemo, useState } from 'react'
import './App.css'

import { ethers } from 'ethers'
import {
  DEFAULT_CONTRACT_ADDRESS,
  LEGACY_LISTINGS_STORAGE_KEY,
  buildEscrowRecord,
  formatTokenAmount,
  getCreateFormError,
  getEscrowRole,
  getEscrowVolumeStartBlock,
  getListingsStorageKey,
  getNextEscrowStep,
  queryEventsInChunks,
  readVolumeCache,
  setDisplayError,
  shortenAddress,
  writeVolumeCache,
} from './lib/escrow'
import { useBrowserWallet } from './hooks/useBrowserWallet'
import { useCircleWallet } from './hooks/useCircleWallet'
import { useEscrowDashboard } from './hooks/useEscrowDashboard'

const ARC_TESTNET = {
  chainId: 5042002,
  chainIdHex: '0x4cef52',
  chainName: 'Arc Testnet',
  rpcUrl: 'https://rpc.testnet.arc.network',
  blockExplorerUrl: 'https://testnet.arcscan.app',
  nativeCurrency: {
    name: 'USDC',
    symbol: 'USDC',
    decimals: 18,
  },
}

const DISPUTE_TIMEOUT_LABEL = '7 days'

const CANONICAL_APP_BASE_URL = 'https://arcescrow.xyz'
const configuredAppBaseUrl = import.meta.env.VITE_APP_URL?.trim().replace(/\/$/, '') || ''
const APP_BASE_URL = configuredAppBaseUrl.includes('arc-escrow-blue.vercel.app')
  ? CANONICAL_APP_BASE_URL
  : configuredAppBaseUrl || CANONICAL_APP_BASE_URL

const ESCROW_MANAGER_ABI = [
  'function usdc() view returns (address)',
  'function nextEscrowId() view returns (uint256)',
  'function contractUsdcBalance() view returns (uint256)',
  'function createEscrow(address seller, address arbiter, uint256 amount) returns (uint256)',
  'function fundEscrow(uint256 escrowId)',
  'function markDelivered(uint256 escrowId)',
  'function releaseFunds(uint256 escrowId)',
  'function refundBuyer(uint256 escrowId)',
  'function sellerRefundBuyer(uint256 escrowId)',
  'function openDispute(uint256 escrowId)',
  'function resolveDispute(uint256 escrowId, bool releaseToSeller)',
  'function cancelEscrow(uint256 escrowId)',
  'function voteTimeoutResolution(uint256 escrowId, bool releaseToSeller)',
  'function DISPUTE_TIMEOUT() view returns (uint256)',
  'function getTimeoutVote(uint256 escrowId) view returns (bool buyerVoted, bool buyerReleaseToSeller, bool sellerVoted, bool sellerReleaseToSeller, uint256 unlocksAt)',
  'function getEscrow(uint256 escrowId) view returns (uint256 id, address buyer, address seller, address arbiter, uint256 amount, uint8 state, uint256 disputeOpenedAt)',
  'event EscrowCreated(uint256 indexed escrowId, address buyer, address indexed seller, address indexed arbiter, uint256 amount)',
  'event EscrowFunded(uint256 indexed escrowId, address indexed buyer, uint256 amount)',
  'event DeliveryMarked(uint256 indexed escrowId, address indexed seller)',
  'event EscrowReleased(uint256 indexed escrowId, address indexed seller, uint256 amount)',
  'event EscrowRefunded(uint256 indexed escrowId, address indexed buyer, uint256 amount)',
  'event DisputeOpened(uint256 indexed escrowId, address indexed openedBy)',
  'event DisputeResolved(uint256 indexed escrowId, address indexed arbiter, address indexed recipient, uint256 amount, bool releasedToSeller)',
  'event EscrowCancelled(uint256 indexed escrowId, address indexed buyer)',
  'event TimeoutVoteCast(uint256 indexed escrowId, address indexed voter, bool releaseToSeller)',
]

const ERC20_ABI = [
  'function approve(address spender, uint256 amount) returns (bool)',
  'function allowance(address owner, address spender) view returns (uint256)',
  'function balanceOf(address account) view returns (uint256)',
  'function decimals() view returns (uint8)',
  'function symbol() view returns (string)',
  'event Approval(address indexed owner, address indexed spender, uint256 value)',
]

const NAV_ITEMS = [
  { id: 'home', label: 'Home' },
  { id: 'seller', label: 'Seller' },
  { id: 'buyer', label: 'Buyer' },
  { id: 'manage', label: 'Manage' },
  { id: 'faq', label: 'FAQ' },
]

const WALLET_CONNECT_OPTIONS = [
  { id: 'metamask', label: 'MetaMask', helper: 'Use your injected browser wallet', action: 'browser', icon: 'metamask' },
  { id: 'coinbase', label: 'Coinbase Wallet', helper: 'Use your injected browser wallet', action: 'browser', icon: 'coinbase' },
  { id: 'walletconnect', label: 'WalletConnect', helper: 'Coming soon', action: 'coming-soon', icon: 'walletconnect' },
  { id: 'browser', label: 'Browser Wallet', helper: 'Works with Rabby, MetaMask, and similar wallets', action: 'browser', icon: 'browser' },
]

const initialCreateForm = {
  seller: '',
  arbiter: '',
  amount: '',
  title: '',
  description: '',
}

const initialListingForm = {
  title: '',
  description: '',
  arbiter: '',
  amount: '',
}

const initialActionForm = {
  escrowId: '',
}

const DASHBOARD_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'buyer', label: 'Buyer' },
  { id: 'seller', label: 'Seller' },
  { id: 'arbiter', label: 'Arbiter' },
  { id: 'active', label: 'Active' },
  { id: 'completed', label: 'Completed' },
]

const WALLET_MODE_STORAGE_KEY = 'arc-escrow-wallet-mode'
const PALETTE_STORAGE_KEY = 'arc-escrow-palette'

const CINEMATIC_PALETTES = [
  { id: 'ocean-solitude', name: 'Ocean Solitude', stops: ['#EAF3F5', '#78B0BE', '#244A73', '#07111F'] },
  { id: 'parisian-dawn', name: 'Parisian Dawn', stops: ['#F8F2EC', '#D6A4A8', '#5E758E', '#171C24'] },
  { id: 'nordic-winter', name: 'Nordic Winter', stops: ['#EFF4F6', '#9CB8C6', '#335B5E', '#0D171C'] },
  { id: 'tokyo-midnight', name: 'Tokyo Midnight', stops: ['#F4E6D2', '#E59654', '#1F6E6A', '#0A1114'] },
  { id: 'california-haze', name: 'California Haze', stops: ['#FCE3C4', '#E08266', '#6A587B', '#181722'] },
  { id: 'hong-kong-1962', name: 'Hong Kong 1962', stops: ['#F7DFC2', '#B23532', '#265952', '#120A0A'] },
  { id: 'arrakis-gold', name: 'Arrakis Gold', stops: ['#FAF0DC', '#E2AF6F', '#9E5B34', '#1A130F'] },
  { id: 'silver-gelatin', name: 'Silver Gelatin', stops: ['#F4F3EE', '#BAB8B1', '#545558', '#0D0E10'] },
  { id: 'roman-afternoon', name: 'Roman Afternoon', stops: ['#FAF1E1', '#D97B54', '#5E6B47', '#1C1612'] },
  { id: 'seoul-afterglow', name: 'Seoul Afterglow', stops: ['#F2EDF6', '#D47B9E', '#3A589C', '#0C1020'] },
]

function getInitialPalette() {
  if (typeof window === 'undefined') {
    return 'ocean-solitude'
  }

  const savedPalette = window.localStorage.getItem(PALETTE_STORAGE_KEY)
  return CINEMATIC_PALETTES.some((palette) => palette.id === savedPalette) ? savedPalette : 'ocean-solitude'
}

// Serif display treatment from the cinematic gradient studies: the second
// word of a heading is set in italic. Text content is unchanged.
function SerifHeadingText({ text }) {
  const [firstWord, secondWord, ...rest] = text.split(' ')
  if (!secondWord) {
    return text
  }
  return (
    <>
      {firstWord} <em className="serif-italic">{secondWord}</em>
      {rest.length > 0 ? ` ${rest.join(' ')}` : ''}
    </>
  )
}

// Arc mark from the prototype: an arc with three nodes, lit by the palette.
function ArcMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 34 34" aria-hidden="true">
      <path d="M4 26 C8 12 26 12 30 26" fill="none" stroke="var(--p2)" strokeWidth="2.6" strokeLinecap="round" />
      <circle cx="4" cy="26" r="3.4" fill="var(--p1)" />
      <circle cx="30" cy="26" r="3.4" fill="var(--p1)" />
      <circle cx="17" cy="13.5" r="3.4" fill="var(--p2)" />
    </svg>
  )
}

function TabIcon({ id }) {
  const common = {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: '1.9',
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
  }
  switch (id) {
    case 'seller':
      return (
        <svg {...common}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      )
    case 'buyer':
      return (
        <svg {...common}>
          <path d="M10 14a5 5 0 0 0 7.07 0l2.83-2.83a5 5 0 0 0-7.07-7.07L11 5.93" />
          <path d="M14 10a5 5 0 0 0-7.07 0L4.1 12.83a5 5 0 0 0 7.07 7.07L13 18.07" />
        </svg>
      )
    case 'manage':
      return (
        <svg {...common}>
          <path d="M4 6h16M4 12h16M4 18h10" />
        </svg>
      )
    case 'faq':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9.3a2.6 2.6 0 1 1 3.4 2.5c-.7.3-.9.8-.9 1.7" />
          <path d="M12 17.2h.01" />
        </svg>
      )
    default:
      return (
        <svg {...common}>
          <path d="M4 11.5 12 4l8 7.5" />
          <path d="M6 10v9h12v-9" />
        </svg>
      )
  }
}

const STEPPER_STATES = ['Created', 'Funded', 'Delivered', 'Released']

function EscrowStepper({ state }) {
  const stateIndex = STEPPER_STATES.indexOf(state)
  const currentIndex = stateIndex === -1 ? 0 : stateIndex
  return (
    <ol className="stepper" aria-label={`Escrow progress${state ? `: ${state}` : ''}`}>
      {STEPPER_STATES.map((step, index) => (
        <li
          key={step}
          className={`stepper__step${index < currentIndex ? ' stepper__step--done' : ''}${
            index === currentIndex ? ' stepper__step--current' : ''
          }`}
          aria-current={index === currentIndex ? 'step' : undefined}
        >
          <span className="stepper__node" aria-hidden="true" />
          <span className="stepper__label">{step}</span>
        </li>
      ))}
    </ol>
  )
}

function getExplorerUrl(path) {
  return `${ARC_TESTNET.blockExplorerUrl}${path}`
}

function sumEventAmounts(events) {
  return events.reduce((total, event) => total + BigInt(event.args.amount.toString()), 0n)
}

function sumSellerDisputeReleaseAmounts(events) {
  return events.reduce((total, event) => {
    if (!event.args.releasedToSeller) {
      return total
    }

    return total + BigInt(event.args.amount.toString())
  }, 0n)
}

function formatTimestamp(timestamp) {
  if (!timestamp) {
    return '--'
  }

  return new Date(timestamp * 1000).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function renderWalletOptionIcon(icon) {
  switch (icon) {
    case 'metamask':
      return (
        <img src="/metamask-logo.png" alt="" />
      )
    case 'coinbase':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="10" fill="#1652F0" />
          <path fill="#fff" d="M12 7.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 1 0 0-9.6Zm0 2.2a2.6 2.6 0 1 1 0 5.2 2.6 2.6 0 1 1 0-5.2Z" />
        </svg>
      )
    case 'walletconnect':
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <rect x="2" y="2" width="20" height="20" rx="6" fill="#0F1720" />
          <path fill="#fff" d="M7.4 9.5a6.5 6.5 0 0 1 9.2 0l0.3 0.3-1.1 1.1-0.3-0.3a5 5 0 0 0-7 0l-0.3 0.3-1.1-1.1zm2 2a3.6 3.6 0 0 1 5.2 0l0.3 0.3-1.1 1.1-0.3-0.3a2 2 0 0 0-3 0l-0.3 0.3-1.1-1.1zm1.9 1.9a1 1 0 0 1 1.4 0l0.8 0.8-1.5 1.5-1.5-1.5z" />
        </svg>
      )
    default:
      return (
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="1.7" />
          <path d="M3 12h18M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18" fill="none" stroke="currentColor" strokeWidth="1.4" />
        </svg>
      )
  }
}

function buildListingLink({ seller, arbiter, amount, title, description }) {
  if (typeof window === 'undefined' || !seller || !amount) {
    return ''
  }

  const baseUrl = APP_BASE_URL || `${window.location.origin}${window.location.pathname}`
  const url = new URL(baseUrl)
  url.hash = 'buyer'
  url.searchParams.set('seller', seller)
  if (arbiter) {
    url.searchParams.set('arbiter', arbiter)
  }
  url.searchParams.set('amount', amount)

  if (title) {
    url.searchParams.set('title', title)
  } else {
    url.searchParams.delete('title')
  }

  if (description) {
    url.searchParams.set('description', description)
  } else {
    url.searchParams.delete('description')
  }

  return url.toString()
}

function buildPersistentListingLink(listingId, listing = null) {
  if (typeof window === 'undefined' || !listingId) {
    return ''
  }

  const baseUrl = APP_BASE_URL || `${window.location.origin}${window.location.pathname}`
  const url = new URL(baseUrl)
  url.hash = 'buyer'
  url.searchParams.set('listing', listingId)

  if (listing?.seller) {
    url.searchParams.set('seller', listing.seller)
  }
  if (listing?.arbiter) {
    url.searchParams.set('arbiter', listing.arbiter)
  }
  if (listing?.amount) {
    url.searchParams.set('amount', listing.amount)
  }
  if (listing?.title) {
    url.searchParams.set('title', listing.title)
  }
  if (listing?.description) {
    url.searchParams.set('description', listing.description)
  }

  return url.toString()
}

function getInitialPage() {
  if (typeof window === 'undefined') {
    return 'home'
  }

  const hashPage = window.location.hash.replace('#', '')
  return NAV_ITEMS.some((item) => item.id === hashPage) ? hashPage : 'home'
}

function App() {
  const [walletMode, setWalletMode] = useState(null)
  const {
    provider,
    signer,
    walletAddress,
    chainId,
    connectBrowserWallet,
    refreshBrowserWalletConnection,
    resetBrowserWalletState,
  } = useBrowserWallet({ setWalletMode })
  const [contractAddress, setContractAddress] = useState(DEFAULT_CONTRACT_ADDRESS)
  const [listingForm, setListingForm] = useState(initialListingForm)
  const [createForm, setCreateForm] = useState(initialCreateForm)
  const [listingLink, setListingLink] = useState('')
  const [savedListings, setSavedListings] = useState([])
  const [approveForm, setApproveForm] = useState(initialActionForm)
  const [fundForm, setFundForm] = useState(initialActionForm)
  const [releaseForm, setReleaseForm] = useState(initialActionForm)
  const [refundForm, setRefundForm] = useState(initialActionForm)
  const [disputeForm, setDisputeForm] = useState(initialActionForm)
  const [resolveForm, setResolveForm] = useState({ escrowId: '', releaseToSeller: 'seller' })
  const [cancelForm, setCancelForm] = useState(initialActionForm)
  const [timeoutVoteForm, setTimeoutVoteForm] = useState({ escrowId: '', releaseToSeller: 'seller' })
  const [timeoutVoteStatus, setTimeoutVoteStatus] = useState(null)
  const [isTimeoutVoteStatusLoading, setIsTimeoutVoteStatusLoading] = useState(false)
  const [lookupId, setLookupId] = useState('')
  const [escrowRecord, setEscrowRecord] = useState(null)
  const [contractBalance, setContractBalance] = useState(null)
  const [usdcAddress, setUsdcAddress] = useState('0x3600000000000000000000000000000000000000')
  const [tokenSymbol, setTokenSymbol] = useState('USDC')
  const [tokenDecimals, setTokenDecimals] = useState(6)
  const [walletBalance, setWalletBalance] = useState(null)
  const [escrowVolume, setEscrowVolume] = useState(null)
  const [escrowVolumeBlock, setEscrowVolumeBlock] = useState(null)
  const [isEscrowVolumeLoading, setIsEscrowVolumeLoading] = useState(false)
  const [allowance, setAllowance] = useState(null)
  const [status, setStatus] = useState('Connect a wallet on Arc Network to start using your escrow contract.')
  const [error, setError] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [activePage, setActivePage] = useState(getInitialPage)
  const [isWalletSheetOpen, setIsWalletSheetOpen] = useState(false)
  const [isWalletModalOpen, setIsWalletModalOpen] = useState(false)
  const [hasCopiedWalletAddress, setHasCopiedWalletAddress] = useState(false)
  const [palette, setPalette] = useState(getInitialPalette)
  const [isPaletteSheetOpen, setIsPaletteSheetOpen] = useState(false)
  // batchMaxCount: 1 disables ethers' JSON-RPC batching. The public Arc RPC rejects the combined
  // payloads a log scan produces, and ethers reports that as "could not coalesce error" or a rate
  // limit, killing the scan partway. One request per call completes reliably instead.
  const publicProvider = useMemo(
    () => new ethers.JsonRpcProvider(ARC_TESTNET.rpcUrl, undefined, { batchMaxCount: 1 }),
    [],
  )

  const {
    circleEmail,
    setCircleEmail,
    circleFlowStep,
    circleMessage,
    setCircleMessage,
    circleOtpRequested,
    circlePendingChallengeId,
    circleDeviceToken,
    circleDeviceEncryptionKey,
    circleOtpToken,
    circleSession,
    isCircleConfigured,
    circlePrimaryWallet,
    canUseCircleWrites,
    circleWalletBalanceLabel,
    handleCircleOtpSubmit,
    handleCircleVerifyOtp,
    handleCircleFinishWalletSetup,
    activateCircleWalletSession,
    refreshCircleWalletSession,
    executeCircleContract,
    resetCircleState,
  } = useCircleWallet({
    theme: 'dark',
    walletMode,
    setWalletMode,
    setError,
    setStatus,
    setIsBusy,
    setIsWalletModalOpen,
    setIsWalletMenuOpen: setIsWalletSheetOpen,
    publicProvider,
  })

  const activeWalletAddress = walletMode === 'circle' ? circlePrimaryWallet?.address || '' : walletAddress
  const activeChainId = walletMode === 'circle' ? ARC_TESTNET.chainId.toString() : chainId
  const hasConnectedWallet = Boolean(activeWalletAddress)
  const isCorrectNetwork = walletMode === 'circle'
    ? Boolean(circlePrimaryWallet?.address)
    : chainId === ARC_TESTNET.chainId.toString()
  const walletButtonLabel = activeWalletAddress ? shortenAddress(activeWalletAddress) : 'Connect Wallet'
  const walletBalanceLabel = walletMode === 'circle' && circleWalletBalanceLabel
    ? circleWalletBalanceLabel
    : `${formatTokenAmount(walletBalance, tokenDecimals)} ${tokenSymbol}`
  const networkLabel = hasConnectedWallet
    ? isCorrectNetwork
      ? ARC_TESTNET.chainName
      : activeChainId
        ? `Wrong network (${activeChainId})`
        : 'Wallet disconnected'
    : 'Wallet disconnected'
  const createFormError = getCreateFormError({
    seller: createForm.seller,
    arbiter: createForm.arbiter,
    amount: createForm.amount,
    walletAddress: activeWalletAddress,
    tokenDecimals,
  })
  // Reads must never go through the injected wallet unless it is actually on Arc. A visitor with
  // MetaMask on some other chain would otherwise eth_call an address that holds no code there, get
  // back "0x", and see ethers fail with "could not decode result data" - even on pages where they
  // never connected a wallet at all. The public Arc RPC is always correct for reads.
  const readProvider = useMemo(
    () => (provider && chainId === ARC_TESTNET.chainId.toString() ? provider : publicProvider),
    [provider, chainId, publicProvider],
  )

  const escrowContract = useMemo(() => {
    if (!readProvider || !contractAddress || !ethers.isAddress(contractAddress)) {
      return null
    }

    return new ethers.Contract(contractAddress, ESCROW_MANAGER_ABI, readProvider)
  }, [readProvider, contractAddress])

  const signerContract = useMemo(() => {
    if (!signer || !contractAddress || !ethers.isAddress(contractAddress)) {
      return null
    }

    return new ethers.Contract(contractAddress, ESCROW_MANAGER_ABI, signer)
  }, [signer, contractAddress])

  const usdcContract = useMemo(() => {
    if (!readProvider || !usdcAddress || !ethers.isAddress(usdcAddress)) {
      return null
    }

    return new ethers.Contract(usdcAddress, ERC20_ABI, readProvider)
  }, [readProvider, usdcAddress])

  const signerUsdcContract = useMemo(() => {
    if (!signer || !usdcAddress || !ethers.isAddress(usdcAddress)) {
      return null
    }

    return new ethers.Contract(usdcAddress, ERC20_ABI, signer)
  }, [signer, usdcAddress])
  const canUseBrowserWrites = Boolean(signerContract)
  const canUseBrowserApprovals = Boolean(signerUsdcContract)
  const canUseActiveWrites = walletMode === 'circle' ? canUseCircleWrites : canUseBrowserWrites
  const canUseActiveApprovals = walletMode === 'circle' ? canUseCircleWrites : canUseBrowserApprovals

  const {
    myEscrows,
    visibleMyEscrows,
    dashboardCounts,
    filteredMyEscrows,
    recentEscrows,
    walletTrend,
    dashboardFilter,
    setDashboardFilter,
    isDashboardLoading,
    isHistoryLoading,
    dismissEscrowId,
    loadMyEscrows,
    loadTransactionHistory,
  } = useEscrowDashboard({
    escrowContract,
    usdcContract,
    activeWalletAddress,
    contractAddress,
    activePage,
    provider,
    publicProvider,
    tokenDecimals,
    setError,
  })

  const dashboardSummary = useMemo(() => {
    const totalVolume = visibleMyEscrows.reduce((sum, escrow) => sum + escrow.amount, 0n)

    return [
      {
        id: 'total',
        label: 'Total Escrows',
        value: visibleMyEscrows.length.toString(),
        helper: 'All buyer, seller, and arbiter escrows tied to this wallet.',
      },
      {
        id: 'active',
        label: 'Active',
        value: dashboardCounts.active.toString(),
        helper: 'Escrows still waiting for funding or settlement.',
      },
      {
        id: 'completed',
        label: 'Completed',
        value: dashboardCounts.completed.toString(),
        helper: 'Released or refunded escrows already closed.',
      },
      {
        id: 'volume',
        label: `Total Volume (${tokenSymbol})`,
        value: formatTokenAmount(totalVolume, tokenDecimals),
        helper: 'Combined escrow amount across your loaded records.',
      },
      {
        id: 'contract-balance',
        label: `Contract Balance (${tokenSymbol})`,
        value: contractBalance == null ? '--' : formatTokenAmount(contractBalance, tokenDecimals),
        helper: 'Total USDC currently held by the escrow contract across all users.',
      },
    ]
  }, [contractBalance, dashboardCounts.active, dashboardCounts.completed, tokenDecimals, tokenSymbol, visibleMyEscrows])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    window.localStorage.setItem('arc-escrow-contract-address', contractAddress)
  }, [contractAddress])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const storedAddress = window.localStorage.getItem('arc-escrow-contract-address')

    if (storedAddress && !DEFAULT_CONTRACT_ADDRESS) {
      setContractAddress(storedAddress)
    }

    const params = new URLSearchParams(window.location.search)
    const arbiter = params.get('arbiter') || ''
    const seller = params.get('seller') || ''
    const amount = params.get('amount') || ''
    const title = params.get('title') || ''
    const description = params.get('description') || ''

    // The listing id in the URL is only a handle for the seller's own device. Everything a buyer
    // needs is carried in the query string by buildPersistentListingLink, so prefill from that
    // instead of reading local storage - the buyer is a different person on a different machine.
    if (seller || amount || title || description) {
      setCreateForm({
        seller,
        arbiter,
        amount,
        title,
        description,
      })
      setActivePage('buyer')
      setStatus('Seller listing loaded. Buyer can now create the escrow.')
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const storedWalletMode = window.localStorage.getItem(WALLET_MODE_STORAGE_KEY)

    // Restore both modes, not just Circle. The browser hook's passive eth_accounts probe only
    // claims the mode when it is still unset, so the stored choice has to be replayed here or a
    // returning Circle user with an authorised extension would come back in browser mode.
    if (storedWalletMode === 'circle' || storedWalletMode === 'browser') {
      setWalletMode(storedWalletMode)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    window.location.hash = activePage
    setIsWalletSheetOpen(false)
  }, [activePage])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined
    }

    const handleHashChange = () => {
      const nextPage = getInitialPage()
      setActivePage((currentPage) => (currentPage === nextPage ? currentPage : nextPage))
      setIsWalletSheetOpen(false)
    }

    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  // Load the connected wallet's own drafts. Listings were previously kept under a single global
  // key, so on a shared browser every wallet saw every other wallet's drafts. Each listing records
  // the seller that made it, so a device's existing drafts can be handed to their rightful owner
  // on first load rather than discarded.
  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const storageKey = getListingsStorageKey(activeWalletAddress)

    if (!storageKey) {
      setSavedListings([])
      return
    }

    const readListings = (key) => {
      try {
        const parsed = JSON.parse(window.localStorage.getItem(key) || '[]')
        return Array.isArray(parsed) ? parsed : []
      } catch {
        return []
      }
    }

    const owned = readListings(storageKey)

    if (owned.length) {
      setSavedListings(owned)
      return
    }

    const inherited = readListings(LEGACY_LISTINGS_STORAGE_KEY).filter(
      (listing) => listing?.seller?.toLowerCase() === activeWalletAddress.toLowerCase(),
    )

    setSavedListings(inherited)

    if (inherited.length) {
      window.localStorage.setItem(storageKey, JSON.stringify(inherited))
    }
  }, [activeWalletAddress])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    const storageKey = getListingsStorageKey(activeWalletAddress)

    // Without a wallet there is no owner to file drafts under, so hold them in memory only.
    if (!storageKey) {
      return
    }

    window.localStorage.setItem(storageKey, JSON.stringify(savedListings))
  }, [savedListings, activeWalletAddress])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    if (walletMode) {
      window.localStorage.setItem(WALLET_MODE_STORAGE_KEY, walletMode)
    } else {
      window.localStorage.removeItem(WALLET_MODE_STORAGE_KEY)
    }
  }, [walletMode])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    document.documentElement.dataset.theme = 'dark'
    document.documentElement.style.colorScheme = 'dark'
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') {
      return
    }

    document.documentElement.dataset.palette = palette
    window.localStorage.setItem(PALETTE_STORAGE_KEY, palette)
  }, [palette])

  useEffect(() => {
    if ((!isWalletModalOpen && !isPaletteSheetOpen && !isWalletSheetOpen) || typeof window === 'undefined') {
      return undefined
    }

    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setIsWalletModalOpen(false)
        setIsPaletteSheetOpen(false)
        setIsWalletSheetOpen(false)
      }
    }

    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [isWalletModalOpen, isPaletteSheetOpen, isWalletSheetOpen])

  useEffect(() => {
    if (!activeWalletAddress) {
      setIsWalletSheetOpen(false)
    }
  }, [activeWalletAddress])

  useEffect(() => {
    const loadContracts = async () => {
      if (!escrowContract) {
        setContractBalance(null)
        return
      }

      try {
        const [nextUsdcAddress, nextBalance] = await Promise.all([
          escrowContract.usdc(),
          escrowContract.contractUsdcBalance(),
        ])

        setUsdcAddress(nextUsdcAddress)
        setContractBalance(nextBalance)
      } catch (contractError) {
        setDisplayError(setError, contractError)
      }
    }

    loadContracts()
  }, [escrowContract])

  useEffect(() => {
    const loadTokenMeta = async () => {
      if (!usdcContract) {
        return
      }

      try {
        const [decimals, symbol] = await Promise.all([
          usdcContract.decimals(),
          usdcContract.symbol(),
        ])

        setTokenDecimals(Number(decimals))
        setTokenSymbol(symbol)
      } catch {
        setTokenDecimals(6)
        setTokenSymbol('USDC')
      }
    }

    loadTokenMeta()
  }, [usdcContract])

  useEffect(() => {
    if (!contractAddress || !ethers.isAddress(contractAddress)) {
      setEscrowVolume(null)
      setEscrowVolumeBlock(null)
      setIsEscrowVolumeLoading(false)
      return undefined
    }

    // Escrow volume is only rendered on the home page, but this scan is hundreds of RPC calls. Left
    // ungated it ran on the buyer and manage pages too, burning the shared request quota on a
    // number nobody was looking at - and once that quota is gone every other call fails, including
    // the ones Circle makes to settle a transaction. Only scan where the figure is actually shown.
    if (activePage !== 'home') {
      setIsEscrowVolumeLoading(false)
      return undefined
    }

    let isCancelled = false
    let currentVolume = 0n
    let lastScannedBlock = null
    let scanQueue = Promise.resolve()
    const volumeContract = new ethers.Contract(contractAddress, ESCROW_MANAGER_ABI, publicProvider)

    const scanReleasedVolume = async (fromBlock, toBlock, shouldReplace = false) => {
      if (fromBlock > toBlock) {
        return
      }

      const [releasedEvents, disputeResolvedEvents] = await Promise.all([
        queryEventsInChunks(volumeContract, volumeContract.filters.EscrowReleased(), fromBlock, toBlock),
        queryEventsInChunks(volumeContract, volumeContract.filters.DisputeResolved(), fromBlock, toBlock),
      ])

      if (isCancelled) {
        return
      }

      const nextVolume =
        sumEventAmounts(releasedEvents) + sumSellerDisputeReleaseAmounts(disputeResolvedEvents)

      currentVolume = shouldReplace ? nextVolume : currentVolume + nextVolume
      lastScannedBlock = toBlock
      setEscrowVolume(currentVolume)
      setEscrowVolumeBlock(toBlock)
      writeVolumeCache(contractAddress, toBlock, currentVolume)
    }

    const handleBlock = (blockNumber) => {
      scanQueue = scanQueue
        .then(async () => {
          if (isCancelled || lastScannedBlock == null || blockNumber <= lastScannedBlock) {
            return
          }

          await scanReleasedVolume(lastScannedBlock + 1, blockNumber)
        })
        .catch((volumeError) => {
          if (!isCancelled) {
            console.warn('Failed to refresh escrow volume:', volumeError)
          }
        })
    }

    const loadEscrowVolume = async () => {
      try {
        setIsEscrowVolumeLoading(true)
        const latestBlock = await publicProvider.getBlockNumber()
        const startBlock = getEscrowVolumeStartBlock(contractAddress, latestBlock)
        const cached = readVolumeCache(contractAddress)
        // Resume from a previous scan when the cache covers a sane range for this contract.
        // Anything outside it (a redeployed contract, a rolled-back chain) falls back to a full scan.
        const canResume =
          cached && cached.lastBlock >= startBlock && cached.lastBlock <= latestBlock

        if (canResume) {
          currentVolume = cached.volume
          lastScannedBlock = cached.lastBlock
          setEscrowVolume(currentVolume)
          setEscrowVolumeBlock(cached.lastBlock)
          await scanReleasedVolume(cached.lastBlock + 1, latestBlock)
        } else {
          await scanReleasedVolume(startBlock, latestBlock, true)
        }

        if (!isCancelled) {
          publicProvider.on('block', handleBlock)
        }
      } catch (volumeError) {
        if (!isCancelled) {
          console.warn('Failed to load escrow volume:', volumeError)
          setEscrowVolume(null)
          setEscrowVolumeBlock(null)
        }
      } finally {
        if (!isCancelled) {
          setIsEscrowVolumeLoading(false)
        }
      }
    }

    loadEscrowVolume()

    return () => {
      isCancelled = true
      publicProvider.off('block', handleBlock)
    }
  }, [contractAddress, publicProvider, activePage])

  const loadWalletData = async () => {
    if (!activeWalletAddress || !usdcContract || !contractAddress || !ethers.isAddress(contractAddress)) {
      setWalletBalance(null)
      setAllowance(null)
      return
    }

    const [nextBalance, nextAllowance] = await Promise.all([
      usdcContract.balanceOf(activeWalletAddress),
      usdcContract.allowance(activeWalletAddress, contractAddress),
    ])

    setWalletBalance(nextBalance)
    setAllowance(nextAllowance)
  }

  useEffect(() => {
    loadWalletData()
      .catch((walletError) => {
        setDisplayError(setError, walletError)
      })
  }, [activeWalletAddress, usdcContract, contractAddress, isBusy])

  const refreshEscrow = async (escrowId) => {
    if (!escrowContract) {
      return
    }

    const record = await escrowContract.getEscrow(escrowId)
    const nextRecord = buildEscrowRecord(record)

    setEscrowRecord(nextRecord)
  }

  const syncEscrowWorkspace = (escrowId) => {
    setLookupId(escrowId)
    setApproveForm({ escrowId })
    setFundForm({ escrowId })
    setReleaseForm({ escrowId })
    setRefundForm({ escrowId })
    setDisputeForm({ escrowId })
    setResolveForm((current) => ({ ...current, escrowId }))
    setCancelForm({ escrowId })
    setTimeoutVoteForm((current) => ({ ...current, escrowId }))
  }

  const refreshLiveData = async (refreshEscrowId) => {
    const targetEscrowId = refreshEscrowId || lookupId

    if (targetEscrowId) {
      await refreshEscrow(targetEscrowId)
    }

    if (escrowContract) {
      setContractBalance(await escrowContract.contractUsdcBalance())
    }

    if (activeWalletAddress) {
      await Promise.all([
        loadWalletData(),
        loadMyEscrows(),
        loadTransactionHistory(),
      ])
    }

    if (canUseCircleWrites) {
      await refreshCircleWalletSession()
    }
  }

  const handleRefreshWallet = async () => {
    try {
      setIsBusy(true)
      setError('')
      setIsWalletSheetOpen(false)
      setStatus('Refreshing wallet, balances, escrows, and transaction history...')

      if (walletMode === 'circle') {
        const refreshedWallet = await activateCircleWalletSession(circleSession, {
          statusPrefix: 'Circle wallet refreshed',
        })

        if (!refreshedWallet?.address) {
          throw new Error('No Circle Arc wallet was found for this session.')
        }
      } else {
        await refreshBrowserWalletConnection()
      }

      await refreshLiveData()
      setStatus('Wallet balance, escrows, and transaction history refreshed.')
    } catch (refreshError) {
      setDisplayError(setError, refreshError)
      setStatus('Wallet refresh could not complete. Try reconnecting if the balance still looks stale.')
    } finally {
      setIsBusy(false)
    }
  }

  const executeActiveWrite = async ({
    browserWork,
    circleContractAddress = contractAddress,
    circleFunctionSignature,
    circleParameters = [],
    pendingMessage,
    successMessage,
    refreshEscrowId,
  }) => {
    try {
      setIsBusy(true)
      setError('')
      let txHash = ''
      let receipt = null

      if (walletMode === 'circle') {
        const result = await executeCircleContract({
          contractAddress: circleContractAddress,
          abiFunctionSignature: circleFunctionSignature,
          abiParameters: circleParameters,
          pendingMessage,
        })
        txHash = result.txHash || ''
        receipt = result.receipt || null
        setStatus(txHash ? `Transaction confirmed: ${txHash}` : successMessage)
      } else {
        const tx = await browserWork()
        txHash = tx.hash
        setStatus(`Transaction sent: ${tx.hash}`)
        receipt = await tx.wait()
      }

      setStatus(successMessage)
      try {
        await refreshLiveData(refreshEscrowId)
      } catch (refreshError) {
        setStatus(`${successMessage} Live data refresh is delayed.`)
        setError('')
        console.warn('Post-transaction refresh failed:', refreshError)
      }

      return { txHash, receipt }
    } catch (txError) {
      setDisplayError(setError, txError)
      return null
    } finally {
      setIsBusy(false)
    }
  }

  const runEscrowAction = async ({
    escrowId,
    browserWork,
    circleFunctionSignature,
    circleParameters = [],
    pendingMessage,
    successMessage,
  }) => {
    const targetEscrowId = `${escrowId || ''}`.trim()

    if (!hasConnectedWallet) {
      setError('Connect a wallet first.')
      return null
    }

    if (!isCorrectNetwork) {
      setError('Switch your wallet to Arc Testnet before sending transactions.')
      return null
    }

    if (!targetEscrowId) {
      setError('Enter an escrow ID first.')
      return null
    }

    return executeActiveWrite({
      browserWork,
      circleFunctionSignature,
      circleParameters,
      pendingMessage,
      successMessage,
      refreshEscrowId: targetEscrowId,
    })
  }

  const handleCheckTimeoutVoteStatus = async () => {
    const targetEscrowId = timeoutVoteForm.escrowId.trim()

    if (!targetEscrowId) {
      setError('Enter an escrow ID first.')
      return
    }

    if (!escrowContract) {
      setError('Connect a wallet or set a valid contract address first.')
      return
    }

    try {
      setIsTimeoutVoteStatusLoading(true)
      setError('')
      const status = await escrowContract.getTimeoutVote(targetEscrowId)
      setTimeoutVoteStatus({
        buyerVoted: status.buyerVoted,
        buyerReleaseToSeller: status.buyerReleaseToSeller,
        sellerVoted: status.sellerVoted,
        sellerReleaseToSeller: status.sellerReleaseToSeller,
        unlocksAt: Number(status.unlocksAt),
      })
    } catch (statusError) {
      setDisplayError(setError, statusError)
      setTimeoutVoteStatus(null)
    } finally {
      setIsTimeoutVoteStatusLoading(false)
    }
  }

  const connectWallet = async () => {
    if (!window.ethereum) {
      setError('No injected wallet found. Install MetaMask or another EVM wallet.')
      return
    }

    try {
      setError('')
      const { chainId: nextChainId } = await connectBrowserWallet()
      setIsWalletModalOpen(false)
      setStatus(
        nextChainId === ARC_TESTNET.chainId.toString()
          ? 'Wallet connected to Arc Testnet. You can create or manage escrows now.'
          : 'Wallet connected. Switch to Arc Testnet before sending transactions.',
      )
    } catch (walletError) {
      setDisplayError(setError, walletError)
    }
  }

  const disconnectWallet = () => {
    if (walletMode === 'circle') {
      resetCircleState()
    } else {
      resetBrowserWalletState()
    }

    setWalletMode(null)
    setWalletBalance(null)
    setAllowance(null)
    setIsWalletSheetOpen(false)
    setError('')
    setStatus('Wallet disconnected from ArcEscrow. Connect again whenever you are ready.')
  }

  const openWalletModal = () => {
    setIsWalletSheetOpen(false)
    setError('')
    if (!circleMessage && isCircleConfigured) {
      setCircleMessage('Use your email to request a Circle OTP, then verify it in the secure Circle window to connect ArcEscrow.')
    }
    setIsWalletModalOpen(true)
  }

  const handleWalletOption = async (action) => {
    if (action === 'browser') {
      await connectWallet()
      return
    }

    setError('')
    setStatus('WalletConnect support is coming soon. For now, use an injected browser wallet or the Circle email flow.')
  }

  const handleCopyWalletAddress = async () => {
    if (!activeWalletAddress) {
      return
    }

    try {
      await navigator.clipboard.writeText(activeWalletAddress)
      setHasCopiedWalletAddress(true)
      setStatus(`${walletMode === 'circle' ? 'Circle' : 'Wallet'} address copied.`)
      setTimeout(() => setHasCopiedWalletAddress(false), 1800)
    } catch (copyError) {
      setError(copyError instanceof Error ? copyError.message : 'Failed to copy wallet address.')
    }
  }

  const switchToArcTestnet = async () => {
    if (!window.ethereum) {
      setError('No injected wallet found. Install MetaMask or another EVM wallet.')
      return
    }

    try {
      setError('')
      setIsBusy(true)

      await window.ethereum.request({
        method: 'wallet_switchEthereumChain',
        params: [{ chainId: ARC_TESTNET.chainIdHex }],
      })

      setStatus('Wallet switched to Arc Testnet.')
    } catch (switchError) {
      if (switchError.code === 4902) {
        try {
          await window.ethereum.request({
            method: 'wallet_addEthereumChain',
            params: [
              {
                chainId: ARC_TESTNET.chainIdHex,
                chainName: ARC_TESTNET.chainName,
                rpcUrls: [ARC_TESTNET.rpcUrl],
                nativeCurrency: ARC_TESTNET.nativeCurrency,
                blockExplorerUrls: [ARC_TESTNET.blockExplorerUrl],
              },
            ],
          })

          setStatus('Arc Testnet was added to your wallet and selected.')
        } catch (addError) {
          setDisplayError(setError, addError)
        }
      } else {
        setDisplayError(setError, switchError)
      }
    } finally {
      setIsBusy(false)
    }
  }

  const handleGenerateListing = (event) => {
    event.preventDefault()

    if (!activeWalletAddress) {
      setError('Connect the seller wallet before generating a buyer link.')
      return
    }

    if (!ethers.isAddress(activeWalletAddress)) {
      setError('Connected wallet is not a valid seller address.')
      return
    }

    const amountError = getCreateFormError({
      seller: activeWalletAddress,
      arbiter: listingForm.arbiter,
      amount: listingForm.amount,
      walletAddress: '',
      tokenDecimals,
    })

    if (amountError && amountError !== 'Enter the seller wallet address.') {
      setError(amountError)
      return
    }

    const nextCreateForm = {
      seller: activeWalletAddress,
      arbiter: listingForm.arbiter.trim(),
      amount: listingForm.amount,
      title: listingForm.title.trim(),
      description: listingForm.description.trim(),
    }
    const listingId = crypto.randomUUID()
    const nextListing = {
      id: listingId,
      seller: activeWalletAddress,
      arbiter: listingForm.arbiter.trim(),
      amount: listingForm.amount,
      title: listingForm.title.trim(),
      description: listingForm.description.trim(),
      createdAt: new Date().toISOString(),
    }

    setCreateForm(nextCreateForm)
    setSavedListings((current) => [nextListing, ...current])
    setListingLink(buildPersistentListingLink(listingId, nextListing) || buildListingLink(nextCreateForm))
    setCopied(false)
    setError('')
    setStatus('Seller listing saved and buyer link generated. Share it with the buyer.')
  }

  const handleCopyListing = async () => {
    if (!listingLink) {
      return
    }

    try {
      await navigator.clipboard.writeText(listingLink)
      setCopied(true)
      setStatus('Listing link copied. Send it to the buyer.')
    } catch {
      setError('Could not copy automatically. Copy the link manually.')
    }
  }

  const handleReviewListing = () => {
    if (!listingLink) {
      return
    }

    window.open(listingLink, '_blank', 'noopener,noreferrer')
  }

  const handleLoadSavedListing = (listing) => {
    setListingForm({
      title: listing.title,
      description: listing.description,
      arbiter: listing.arbiter || '',
      amount: listing.amount,
    })
    setCreateForm({
      seller: listing.seller,
      arbiter: listing.arbiter || '',
      amount: listing.amount,
      title: listing.title,
      description: listing.description,
    })
    setListingLink(buildPersistentListingLink(listing.id, listing))
    setCopied(false)
    setStatus(`Saved listing "${listing.title || `#${listing.id.slice(0, 6)}`}" loaded.`)
  }

  const handleDeleteSavedListing = (listingId) => {
    setSavedListings((current) => current.filter((listing) => listing.id !== listingId))
    if (listingLink.includes(`listing=${listingId}`)) {
      setListingLink('')
    }
    setStatus('Saved listing removed.')
  }

  const goToPage = (pageId, event) => {
    if (event?.currentTarget instanceof HTMLElement) {
      event.currentTarget.blur()
    }

    setActivePage(pageId)
  }

  const handleCreateEscrow = async (event) => {
    event.preventDefault()

    if (!hasConnectedWallet) {
      setError('Connect a wallet first.')
      return
    }

    if (!canUseActiveWrites) {
      setError(
        walletMode === 'circle'
          ? 'Circle wallet is still syncing. Wait a moment, then try creating the escrow again.'
          : 'Connect a wallet first.',
      )
      return
    }

    if (!isCorrectNetwork) {
      setError('Switch your wallet to Arc Testnet before creating an escrow.')
      return
    }

    try {
      setIsBusy(true)
      setError('')

      const amount = ethers.parseUnits(createForm.amount, tokenDecimals)
      const result = await executeActiveWrite({
        browserWork: () => signerContract.createEscrow(createForm.seller, createForm.arbiter, amount),
        circleFunctionSignature: 'createEscrow(address,address,uint256)',
        circleParameters: [createForm.seller, createForm.arbiter, amount.toString()],
        pendingMessage: 'Open Circle to approve escrow creation...',
        successMessage: 'Escrow created successfully.',
      })

      if (!result?.receipt) {
        return
      }

      const log = result.receipt.logs
        .map((entry) => {
          try {
            return new ethers.Interface(ESCROW_MANAGER_ABI).parseLog(entry)
          } catch {
            return null
          }
        })
        .find((entry) => entry?.name === 'EscrowCreated')

      const escrowId = log?.args?.escrowId?.toString()

      if (escrowId) {
        syncEscrowWorkspace(escrowId)
        setActivePage('manage')
        setStatus(`Escrow #${escrowId} created successfully.`)
      } else {
        setStatus('Escrow created successfully.')
      }

      setCreateForm(initialCreateForm)
      try {
        await refreshLiveData(escrowId)
      } catch (refreshError) {
        const successLabel = escrowId
          ? `Escrow #${escrowId} created successfully.`
          : 'Escrow created successfully.'
        setStatus(`${successLabel} Live data refresh is delayed.`)
        setError('')
        console.warn('Post-create refresh failed:', refreshError)
      }
    } catch (createError) {
      setDisplayError(setError, createError)
    } finally {
      setIsBusy(false)
    }
  }

  const handleApprove = async (event) => {
    event.preventDefault()

    if (!contractAddress) {
      setError('Connect a wallet and provide your deployed contract address first.')
      return
    }

    if (!isCorrectNetwork) {
      setError('Switch your wallet to Arc Testnet before approving USDC.')
      return
    }

    const targetId = approveForm.escrowId || lookupId

    if (!targetId) {
      setError('Enter an escrow ID so the app can read its amount before approval.')
      return
    }

    try {
      setError('')
      setIsBusy(true)
      const record = await escrowContract.getEscrow(targetId)
      const approveResult = await executeActiveWrite({
        browserWork: () => signerUsdcContract.approve(contractAddress, record.amount),
        circleContractAddress: usdcAddress,
        circleFunctionSignature: 'approve(address,uint256)',
        circleParameters: [contractAddress, record.amount.toString()],
        pendingMessage: 'Open Circle to approve the USDC allowance...',
        successMessage: `Allowance updated for escrow #${targetId}.`,
        refreshEscrowId: targetId,
      })

      if (!approveResult) {
        return
      }

      setStatus(`Allowance updated for escrow #${targetId}.`)
      try {
        await refreshLiveData(targetId)
        setAllowance(await usdcContract.allowance(activeWalletAddress, contractAddress))
      } catch (refreshError) {
        setStatus(`Allowance updated for escrow #${targetId}. Live data refresh is delayed.`)
        setError('')
        console.warn('Post-approval refresh failed:', refreshError)
      }
    } catch (approveError) {
      setDisplayError(setError, approveError)
    } finally {
      setIsBusy(false)
    }
  }

  const buyerStatusMessage = useMemo(() => {
    if (createFormError) {
      return ''
    }

    if (!hasConnectedWallet) {
      return 'Connect a wallet to create the escrow.'
    }

    if (!isCorrectNetwork) {
      return 'Switch to Arc Testnet before creating the escrow.'
    }

    if (!canUseActiveWrites) {
      return walletMode === 'circle'
        ? 'Circle wallet is still syncing. Give it a moment before creating the escrow.'
        : 'Wallet signer is still loading. Give it a moment and try again.'
    }

    return walletMode === 'circle'
      ? 'Circle will open a secure approval window after you tap Create Escrow.'
      : 'Your connected browser wallet will ask you to confirm the escrow transaction.'
  }, [canUseActiveWrites, createFormError, hasConnectedWallet, isCorrectNetwork, walletMode])

  const shouldShowCircleVerification = useMemo(() => {
    if (circleOtpRequested) {
      return true
    }

    if (circleFlowStep === 'otp-sent' || circleFlowStep === 'verifying') {
      return true
    }

    if (circleOtpToken || circleDeviceToken || circleDeviceEncryptionKey) {
      return true
    }

    if (circleSession || circlePrimaryWallet) {
      return false
    }

    const normalizedMessage = circleMessage.toLowerCase()
    return normalizedMessage.includes('otp requested') || normalizedMessage.includes('fresh otp')
  }, [
    circleDeviceEncryptionKey,
    circleDeviceToken,
    circleFlowStep,
    circleMessage,
    circleOtpRequested,
    circleOtpToken,
    circlePrimaryWallet,
    circleSession,
  ])

  const canOpenCircleVerifier = shouldShowCircleVerification && Boolean(
    circleDeviceToken && circleDeviceEncryptionKey,
  )

  const handleLookup = async (event) => {
    event.preventDefault()

    if (!lookupId) {
      setError('Enter an escrow ID to inspect.')
      return
    }

    try {
      setError('')
      await refreshEscrow(lookupId)
      syncEscrowWorkspace(lookupId)
      setStatus(`Loaded escrow #${lookupId}.`)
    } catch (lookupError) {
      setDisplayError(setError, lookupError)
    }
  }

  const handleLoadDashboardEscrow = (escrow) => {
    syncEscrowWorkspace(escrow.id)
    setEscrowRecord(escrow)
    setStatus(`Escrow #${escrow.id} loaded from your dashboard.`)
  }

  const handleDismissDashboardEscrow = (escrow) => {
    dismissEscrowId(escrow.id)

    if (escrowRecord?.id === escrow.id) {
      setEscrowRecord(null)
    }

    setStatus(`Escrow #${escrow.id} removed from this dashboard view. The onchain escrow is unchanged.`)
  }

  const activePalette = CINEMATIC_PALETTES.find((item) => item.id === palette) || CINEMATIC_PALETTES[0]

  return (
    <main className={`app-shell${isWalletModalOpen || isPaletteSheetOpen || isWalletSheetOpen ? ' app-shell--sheet-open' : ''}`}>
      <header className="topbar">
        <div className="topbar__inner">
          <button
            type="button"
            className="brand"
            onClick={(event) => goToPage('home', event)}
            aria-label="ArcEscrow home"
          >
            <ArcMark />
            <span className="brand__text">
              <span className="brand__wordmark">
                Arc<span className="brand__wordmark-accent">Escrow</span>
              </span>
              <span className="brand__sublabel">ARC NETWORK ESCROW</span>
            </span>
          </button>
          <nav className="pill-nav" aria-label="Primary">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`pill-nav__link${activePage === item.id ? ' pill-nav__link--active' : ''}`}
                onClick={(event) => goToPage(item.id, event)}
                aria-current={activePage === item.id ? 'page' : undefined}
              >
                {item.label}
              </button>
            ))}
          </nav>
          <div className="topbar__actions">
            <div className="balance-chip" aria-label={`Available balance ${walletBalanceLabel}`}>
              <span className="balance-chip__label">Balance</span>
              <strong className="balance-chip__value">{walletBalanceLabel}</strong>
            </div>
            {hasConnectedWallet && !isCorrectNetwork && chainId ? (
              <button type="button" className="button-accent topbar__switch" onClick={switchToArcTestnet} disabled={isBusy}>
                Switch to Arc
              </button>
            ) : null}
            <button
              type="button"
              className="palette-swatch"
              onClick={() => setIsPaletteSheetOpen(true)}
              aria-haspopup="dialog"
              aria-label={`Gradient palette: ${activePalette.name}. Change palette`}
              title={`Gradient: ${activePalette.name}`}
            >
              <span className="palette-swatch__circle" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="connect-button"
              onClick={hasConnectedWallet ? () => setIsWalletSheetOpen(true) : openWalletModal}
              disabled={isBusy}
              aria-haspopup="dialog"
            >
              <span
                className={`connect-button__dot${hasConnectedWallet && isCorrectNetwork ? ' connect-button__dot--ok' : ''}`}
                aria-hidden="true"
              />
              <span className="connect-button__label">{walletButtonLabel}</span>
            </button>
          </div>
        </div>
      </header>

      <nav className="tab-bar" aria-label="Primary">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`tab-bar__tab${activePage === item.id ? ' tab-bar__tab--active' : ''}`}
            onClick={(event) => goToPage(item.id, event)}
            aria-current={activePage === item.id ? 'page' : undefined}
          >
            <TabIcon id={item.id} />
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="app-main">
        {activePage !== 'home' ? (
          <section className="top-band top-band--page">
            <div className="top-band__content">
              <p className="eyebrow">
                {activePage === 'seller' && 'Seller link'}
                {activePage === 'buyer' && 'Buyer checkout'}
                {activePage === 'manage' && 'Escrow lifecycle'}
                {activePage === 'faq' && 'Questions'}
              </p>
              <h1>
                {activePage === 'seller' && (
                  <>
                    Create and share a polished <em className="serif-italic">payment link</em> for every deal.
                  </>
                )}
                {activePage === 'buyer' && (
                  <>
                    Open a listing link, review the order, and create <em className="serif-italic">escrow</em>.
                  </>
                )}
                {activePage === 'manage' && (
                  <>
                    Approve, fund, release, refund, inspect <em className="serif-italic">live escrows</em>, and review
                    wallet activity.
                  </>
                )}
                {activePage === 'faq' && (
                  <>
                    Everything buyers and sellers need to understand <em className="serif-italic">ArcEscrow</em>.
                  </>
                )}
              </h1>
              <p className="lede">
                {activePage === 'seller' &&
                  'Connect a seller wallet, define the item and price, then generate a shareable link that opens directly in the buyer flow.'}
                {activePage === 'buyer' &&
                  'The buyer sees the seller address, arbiter, and amount prefilled, then creates an onchain escrow before approving and locking funds.'}
                {activePage === 'manage' &&
                  'Track the contract state, approve USDC, lock funds, mark delivery, complete or dispute escrows, and review history from one workspace.'}
                {activePage === 'faq' &&
                  'Learn how seller links, arbiters, buyer funding, escrow IDs, Arc Testnet, and USDC all fit together in the live app.'}
              </p>
            </div>
          </section>
        ) : null}

        <section className={`workspace workspace--${activePage}`}>
          {activePage === 'home' ? (
          <section className="home-overview">
            <section className="top-band top-band--dashboard home-hero">
              <div className="top-band__content">
                <p className="eyebrow">One link, one escrow</p>
                <h1>
                  Turn <em className="serif-italic">any</em> deal into a link you can send in one message.
                </h1>
                <p className="lede">
                  Create a listing, share the link, and let the buyer fund it themselves. ArcEscrow handles delivery confirmation, disputes, and the 7-day timeout automatically.
                </p>
                <div className="hero-links">
                  <button type="button" onClick={() => goToPage('seller')}>
                    Create a deal link <span aria-hidden="true">&rarr;</span>
                  </button>
                  <button type="button" className="button-secondary" onClick={() => goToPage('buyer')}>Open a buyer link</button>
                </div>
                <dl className="hero-meta">
                  <div>
                    <dt>Network</dt>
                    <dd>Arc · Chain ID {ARC_TESTNET.chainId}</dd>
                  </div>
                  <div>
                    <dt>Settles in</dt>
                    <dd>{tokenSymbol}</dd>
                  </div>
                  <div>
                    <dt>Auto-release</dt>
                    <dd>{DISPUTE_TIMEOUT_LABEL} timeout</dd>
                  </div>
                </dl>
              </div>
              <div className="ticket hero-ticket" aria-label="ArcEscrow volume">
                <div className="ticket__head">
                  <p className="ticket__kicker">Live · all escrows</p>
                  <span className="ticket__tag">On-chain</span>
                </div>
                <h2 className="ticket__title">Escrow volume</h2>
                <p className="ticket__amount">
                  {isEscrowVolumeLoading && escrowVolume == null ? (
                    'Syncing...'
                  ) : (
                    <>
                      {formatTokenAmount(escrowVolume, tokenDecimals)}{' '}
                      <span className="ticket__amount-unit">{tokenSymbol}</span>
                    </>
                  )}
                </p>
                <div className="ticket__perforation" aria-hidden="true" />
                <dl className="ticket__rows">
                  <div>
                    <dt>Network</dt>
                    <dd>{networkLabel}</dd>
                  </div>
                  <div>
                    <dt>Chain ID</dt>
                    <dd>{ARC_TESTNET.chainId}</dd>
                  </div>
                  {escrowVolumeBlock ? (
                    <div>
                      <dt>Synced as of block</dt>
                      <dd>{escrowVolumeBlock.toLocaleString()}</dd>
                    </div>
                  ) : null}
                </dl>
                <button type="button" className="button-secondary ticket__action" onClick={() => goToPage('manage')}>
                  View escrows
                </button>
              </div>
            </section>

            <div className="overview-stats-stack">
              <section className="panel overview-panel">
                <div className="panel__header">
                  <div>
                    <p className="section-label">Recent</p>
                    <h3>Recent Escrows</h3>
                  </div>
                </div>
                {!hasConnectedWallet ? (
                  <div className="empty-state">
                    <h3>Connect a wallet</h3>
                    <p className="hint">Connect a wallet to see your most recent escrows.</p>
                    <button type="button" onClick={openWalletModal}>
                      Connect Wallet
                    </button>
                  </div>
                ) : isDashboardLoading ? (
                  <p className="hint">Loading wallet escrows from the contract...</p>
                ) : recentEscrows.length ? (
                  <div className="dashboard-list">
                    {recentEscrows.map((escrow) => (
                      <article key={escrow.id} className="dashboard-item">
                        <div className="dashboard-item__summary">
                          <div>
                            <p className="section-label">Escrow #{escrow.id}</p>
                            <h4>{formatTokenAmount(escrow.amount, tokenDecimals)} {tokenSymbol}</h4>
                          </div>
                          <span className={`status-pill status-pill--${escrow.state.toLowerCase()}`}>{escrow.state}</span>
                        </div>
                        <div className="dashboard-item__actions">
                          <button
                            type="button"
                            className="button-secondary"
                            onClick={() => {
                              handleLoadDashboardEscrow(escrow)
                              goToPage('manage')
                            }}
                          >
                            Open in Manage
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : (
                  <p className="hint">No escrows yet for this wallet.</p>
                )}
              </section>

              <section className="panel overview-panel overview-panel--chart">
                <div className="panel__header">
                  <div>
                    <p className="section-label">Activity</p>
                    <h3>7-day wallet activity</h3>
                  </div>
                </div>
                {!hasConnectedWallet ? (
                  <div className="chart-empty-state">
                    <strong>Connect a wallet</strong>
                    <p>Wallet activity from the last 7 days will appear here once you're connected.</p>
                  </div>
                ) : isHistoryLoading ? (
                  <p className="hint">Loading transaction history...</p>
                ) : walletTrend.hasData ? (
                  <>
                    <div className="chart-placeholder">
                      <svg viewBox="0 0 480 220" preserveAspectRatio="none" aria-hidden="true">
                        <path d={walletTrend.path} fill="none" stroke="var(--accent-strong)" strokeWidth="2" />
                      </svg>
                    </div>
                    <div className="chart-label-row">
                      {walletTrend.buckets.map((bucket) => (
                        <span key={bucket.key}>{bucket.label}</span>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="chart-empty-state">
                    <strong>No recent activity</strong>
                    <p>Fund, release, or refund an escrow to see 7-day trend data here.</p>
                  </div>
                )}
              </section>
            </div>
          </section>
        ) : null}

        {activePage === 'home' ? (
          <div className="toolbar">
            <div>
              <p className="section-label">Overview</p>
              <h2>
                <SerifHeadingText text="Choose a workflow below or jump into the next step." />
              </h2>
            </div>
          </div>
        ) : null}

        <div className="page-grid">
          <button type="button" className="panel page-card" onClick={() => goToPage('seller')}>
            <p className="page-card__role">Seller</p>
            <h3>Create and share links</h3>
            <p>Build a buyer-ready payment link with title, description, and price.</p>
            <span className="page-card__go">Create a link <span aria-hidden="true">&rarr;</span></span>
          </button>
          <button type="button" className="panel page-card" onClick={() => goToPage('buyer')}>
            <p className="page-card__role">Buyer</p>
            <h3>Create escrow</h3>
            <p>Open a seller link, review the deal, and create the escrow transaction.</p>
            <span className="page-card__go">Open a link <span aria-hidden="true">&rarr;</span></span>
          </button>
          <button type="button" className="panel page-card" onClick={() => goToPage('manage')}>
            <p className="page-card__role">Manage</p>
            <h3>Run the lifecycle</h3>
            <p>Approve, fund, release, refund, and inspect escrows already created onchain.</p>
            <span className="page-card__go">Run escrows <span aria-hidden="true">&rarr;</span></span>
          </button>
          <button type="button" className="panel page-card" onClick={() => goToPage('faq')}>
            <p className="page-card__role">FAQ</p>
            <h3>Understand the flow</h3>
            <p>Read the practical explanation of how ArcEscrow works for both sides.</p>
            <span className="page-card__go">Read answers <span aria-hidden="true">&rarr;</span></span>
          </button>
        </div>

        <div className="grid">
          <section className="panel panel--full page-section page-section--manage">
            <div className="panel__header">
              <div>
                <p className="section-label">Dashboard</p>
                <h3>My escrows</h3>
              </div>
              <span className="chip">{myEscrows.length} linked to this wallet</span>
            </div>
            <p className="hint">
              Connected wallet escrows appear here so you can reopen active trades without relying on memory alone.
            </p>
            <div className="dashboard-summary-grid">
              {dashboardSummary.map((card) => (
                <article key={card.id} className="dashboard-summary-card">
                  <span>{card.label}</span>
                  <strong>{card.value}</strong>
                  <p>{card.helper}</p>
                </article>
              ))}
            </div>
            <div className="dashboard-filter-row">
              {DASHBOARD_FILTERS.map((filter) => (
                <button
                  key={filter.id}
                  type="button"
                  className={`dashboard-filter ${dashboardFilter === filter.id ? 'dashboard-filter--active' : ''}`}
                  onClick={() => setDashboardFilter(filter.id)}
                >
                  <span>{filter.label}</span>
                  <strong>{dashboardCounts[filter.id]}</strong>
                </button>
              ))}
            </div>
            {!hasConnectedWallet ? (
              <p className="hint">Connect a wallet to load escrows where you're the buyer, seller, or arbiter.</p>
            ) : isDashboardLoading ? (
              <p className="hint">Loading wallet escrows from the contract...</p>
            ) : filteredMyEscrows.length ? (
              <div className="dashboard-list">
                {filteredMyEscrows.map((escrow) => (
                  <article key={escrow.id} className="dashboard-item">
                    <div className="dashboard-item__summary">
                      <div>
                        <p className="section-label">Escrow #{escrow.id}</p>
                        <h4>{formatTokenAmount(escrow.amount, tokenDecimals)} {tokenSymbol}</h4>
                      </div>
                      <span className={`status-pill status-pill--${escrow.state.toLowerCase()}`}>{escrow.state}</span>
                    </div>
                    <div className="dashboard-item__meta">
                      <div>
                        <span>Role</span>
                        <strong>{getEscrowRole(escrow, activeWalletAddress) || 'Viewer'}</strong>
                      </div>
                      <div>
                        <span>Buyer</span>
                        <strong>{shortenAddress(escrow.buyer)}</strong>
                      </div>
                      <div>
                        <span>Seller</span>
                        <strong>{shortenAddress(escrow.seller)}</strong>
                      </div>
                      <div>
                        <span>Arbiter</span>
                        <strong>{shortenAddress(escrow.arbiter)}</strong>
                      </div>
                      <div>
                        <span>Next step</span>
                        <strong>{getNextEscrowStep(escrow.state)}</strong>
                      </div>
                    </div>
                    <div className="dashboard-item__actions">
                      <button type="button" className="button-secondary" onClick={() => handleLoadDashboardEscrow(escrow)}>
                        Load into Manage
                      </button>
                      <button
                        type="button"
                        className="button-secondary"
                        onClick={() => {
                          handleLoadDashboardEscrow(escrow)
                          setDashboardFilter('all')
                        }}
                      >
                        Prepare next step
                      </button>
                      <button
                        type="button"
                        className="button-secondary dashboard-item__delete"
                        onClick={() => handleDismissDashboardEscrow(escrow)}
                      >
                        Delete
                      </button>
                      <a href={getExplorerUrl(`/address/${contractAddress}`)} target="_blank" rel="noreferrer">
                        View contract
                      </a>
                    </div>
                  </article>
                ))}
              </div>
            ) : (
              <p className="hint">No escrows match this filter yet. Create one as a buyer or receive one as a seller to populate the dashboard.</p>
            )}

          </section>

          <form className="panel panel--wide page-section page-section--seller" onSubmit={handleGenerateListing}>
            <div className="panel__header">
              <div>
                <p className="section-label">Seller</p>
                <h3>Create a payment link</h3>
              </div>
              <span className="chip">Shareable</span>
            </div>
            <p className="hint">Seller connects a wallet, sets a price, and sends the buyer a link with the deal prefilled.</p>
            <label>
              <span>Seller wallet</span>
              <input value={activeWalletAddress} readOnly placeholder="Connect seller wallet" />
            </label>
            <label>
              <span>Title</span>
              <input
                value={listingForm.title}
                onChange={(event) =>
                  setListingForm((current) => ({ ...current, title: event.target.value }))
                }
                placeholder="Gaming laptop"
              />
            </label>
            <label>
              <span>Description</span>
              <input
                value={listingForm.description}
                onChange={(event) =>
                  setListingForm((current) => ({ ...current, description: event.target.value }))
                }
                placeholder="Lightly used, charger included"
              />
            </label>
            <label>
              <span>Arbiter wallet</span>
              <input
                value={listingForm.arbiter}
                onChange={(event) =>
                  setListingForm((current) => ({ ...current, arbiter: event.target.value.trim() }))
                }
                placeholder="0x..."
              />
            </label>
            <label>
              <span>Price ({tokenSymbol})</span>
              <input
                value={listingForm.amount}
                onChange={(event) =>
                  setListingForm((current) => ({ ...current, amount: event.target.value }))
                }
                inputMode="decimal"
                placeholder="5"
              />
            </label>
            <button type="submit" disabled={isBusy || !isCorrectNetwork}>
              Generate Buyer Link
            </button>
            {listingLink ? (
              <div className="listing-link-box">
                <span>Buyer link</span>
                <a href={listingLink}>{listingLink}</a>
                <div className="listing-link-actions">
                  <button type="button" className="button-secondary" onClick={handleReviewListing}>
                    Review Link
                  </button>
                  <button type="button" className="button-secondary" onClick={handleCopyListing}>
                    {copied ? 'Copied' : 'Copy Link'}
                  </button>
                </div>
              </div>
            ) : null}
            <div className="saved-listings">
              <div className="panel__header">
                <div>
                  <p className="section-label">Saved listings</p>
                  <h3>Persistent seller links</h3>
                </div>
                <span className="chip">{savedListings.length} saved</span>
              </div>
              {savedListings.length ? (
                <div className="saved-listings__list">
                  {savedListings.map((listing) => (
                    <article key={listing.id} className="saved-listing-card">
                      <div>
                        <h4>{listing.title || 'Untitled listing'}</h4>
                        <p>{listing.description || 'No description added yet.'}</p>
                      </div>
                      <div className="saved-listing-card__meta">
                        <span>{listing.amount} {tokenSymbol}</span>
                        <strong>{shortenAddress(listing.seller)}</strong>
                      </div>
                      <div className="saved-listing-card__actions">
                        <button type="button" className="button-secondary" onClick={() => handleLoadSavedListing(listing)}>
                          Load listing
                        </button>
                        <a href={buildPersistentListingLink(listing.id)} target="_blank" rel="noreferrer">
                          Open page
                        </a>
                        <button type="button" className="button-secondary" onClick={() => handleDeleteSavedListing(listing.id)}>
                          Delete
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="hint">Saved listings will stay here on this device, so you can reopen and share them later.</p>
              )}
            </div>
          </form>

          <aside className="ticket page-section page-section--seller" aria-label="Buyer preview of your listing">
            <div className="ticket__head">
              <p className="ticket__kicker">Buyer preview</p>
              <span className="ticket__tag">{listingLink ? 'Link ready' : 'Draft'}</span>
            </div>
            <h2 className="ticket__title">{listingForm.title || 'Your listing title'}</h2>
            <p className="ticket__amount">
              {listingForm.amount || '--'} <span className="ticket__amount-unit">{tokenSymbol}</span>
            </p>
            <div className="ticket__perforation" aria-hidden="true" />
            <dl className="ticket__rows">
              <div>
                <dt>Seller</dt>
                <dd>{activeWalletAddress ? shortenAddress(activeWalletAddress) : 'Connect seller wallet'}</dd>
              </div>
              <div>
                <dt>Arbiter</dt>
                <dd>{listingForm.arbiter ? shortenAddress(listingForm.arbiter) : 'Not set'}</dd>
              </div>
              <div>
                <dt>Description</dt>
                <dd>{listingForm.description || 'No description added yet.'}</dd>
              </div>
            </dl>
            <p className="hint">This is exactly what the buyer sees when they open your link.</p>
          </aside>

          <form className="panel panel--wide page-section page-section--buyer" onSubmit={handleCreateEscrow}>
            <div className="panel__header">
              <div>
                <p className="section-label">Protocol</p>
                <h3>Contract target</h3>
              </div>
              <span className="chip">{tokenSymbol} settled</span>
            </div>
            <label>
              <span>Escrow manager address</span>
              <input
                value={contractAddress}
                onChange={(event) => setContractAddress(event.target.value.trim())}
                placeholder="0x..."
              />
            </label>
            <div className="meta-grid">
              <div>
                <span>Network</span>
                <strong>{ARC_TESTNET.chainName}</strong>
              </div>
              <div>
                <span>USDC token</span>
                <strong>{shortenAddress(usdcAddress)}</strong>
              </div>
              <div>
                <span>Your balance</span>
                <strong>{walletBalanceLabel}</strong>
              </div>
              <div>
                <span>Allowance</span>
                <strong>{formatTokenAmount(allowance, tokenDecimals)} {tokenSymbol}</strong>
              </div>
            </div>
            {contractAddress && ethers.isAddress(contractAddress) ? (
              <p className="hint">
                Using ArcEscrowManagerV2.{' '}
                <a href={getExplorerUrl(`/address/${contractAddress}`)} target="_blank" rel="noreferrer">
                  View contract on ArcScan
                </a>
              </p>
            ) : (
              <p className="hint">
                Add a valid escrow manager address before creating or funding escrows.
              </p>
            )}
            <p className="hint">
              <a href="https://faucet.circle.com/" target="_blank" rel="noreferrer">
                Need test funds? Open the Circle faucet
              </a>
            </p>
          </form>

          <form className="panel page-section page-section--buyer" onSubmit={handleCreateEscrow}>
            <div className="panel__header">
              <div>
                <p className="section-label">Buyer</p>
                <h3>Open link and create escrow</h3>
              </div>
            </div>
            <label>
              <span>Item</span>
              <input
                value={createForm.title}
                onChange={(event) =>
                  setCreateForm((current) => ({ ...current, title: event.target.value }))
                }
                placeholder="Listing title"
              />
            </label>
            <label>
              <span>Description</span>
              <input
                value={createForm.description}
                onChange={(event) =>
                  setCreateForm((current) => ({ ...current, description: event.target.value }))
                }
                placeholder="Listing description"
              />
            </label>
            <label>
              <span>Seller wallet</span>
              <input
                value={createForm.seller}
                onChange={(event) =>
                  setCreateForm((current) => ({ ...current, seller: event.target.value.trim() }))
                }
                placeholder="0x..."
              />
            </label>
            <label>
              <span>Arbiter wallet</span>
              <input
                value={createForm.arbiter}
                onChange={(event) =>
                  setCreateForm((current) => ({ ...current, arbiter: event.target.value.trim() }))
                }
                placeholder="0x..."
              />
            </label>
            <label>
              <span>Amount ({tokenSymbol})</span>
              <input
                value={createForm.amount}
                onChange={(event) =>
                  setCreateForm((current) => ({ ...current, amount: event.target.value }))
                }
                inputMode="decimal"
                placeholder="250.00"
              />
            </label>
            {createFormError ? <p className="inline-error">{createFormError}</p> : null}
            {!createFormError && buyerStatusMessage ? <p className="inline-note">{buyerStatusMessage}</p> : null}
            <button type="submit" disabled={isBusy || !isCorrectNetwork || !canUseActiveWrites || Boolean(createFormError)}>
              {walletMode === 'circle' ? 'Create Escrow with Circle' : 'Create Escrow'}
            </button>
            {status ? <p className="inline-status">{status}</p> : null}
            {error ? <p className="inline-error">{error}</p> : null}
          </form>

          <aside className="ticket page-section page-section--buyer" aria-label="Escrow summary">
            <div className="ticket__head">
              <p className="ticket__kicker">Escrow summary</p>
              <span className={`status-pill status-pill--${(escrowRecord?.state || 'Created').toLowerCase()}`}>
                {escrowRecord?.state || 'Created'}
              </span>
            </div>
            <h2 className="ticket__title">{createForm.title || (escrowRecord ? `Escrow #${escrowRecord.id}` : 'Your escrow')}</h2>
            <p className="ticket__amount">
              {createForm.amount || (escrowRecord ? formatTokenAmount(escrowRecord.amount, tokenDecimals) : '--')}{' '}
              <span className="ticket__amount-unit">{tokenSymbol}</span>
            </p>
            <div className="ticket__perforation" aria-hidden="true" />
            <EscrowStepper state={escrowRecord?.state || 'Created'} />
            <dl className="ticket__rows">
              <div>
                <dt>Seller</dt>
                <dd>{createForm.seller ? shortenAddress(createForm.seller) : 'From seller link'}</dd>
              </div>
              <div>
                <dt>Arbiter</dt>
                <dd>{createForm.arbiter ? shortenAddress(createForm.arbiter) : 'Not set'}</dd>
              </div>
              <div>
                <dt>Timeout</dt>
                <dd>{DISPUTE_TIMEOUT_LABEL} dispute timeout</dd>
              </div>
            </dl>
          </aside>

          <form className="panel page-section page-section--manage" onSubmit={handleApprove}>
            <div className="panel__header">
              <div>
                <p className="section-label">Flow 2</p>
                <h3>Approve funds</h3>
              </div>
            </div>
            <label>
              <span>Escrow ID</span>
              <input
                value={approveForm.escrowId}
                onChange={(event) => setApproveForm({ escrowId: event.target.value })}
                inputMode="numeric"
                placeholder="0"
              />
            </label>
            <p className="hint">Reads the escrow amount from-chain and approves that exact amount for funding.</p>
            <button type="submit" disabled={isBusy || !isCorrectNetwork || !canUseActiveApprovals}>
              {isCorrectNetwork ? 'Approve USDC' : 'Switch Network First'}
            </button>
          </form>

          <form
            className="panel page-section page-section--manage"
            onSubmit={(event) => {
              event.preventDefault()
              void runEscrowAction({
                escrowId: cancelForm.escrowId,
                browserWork: () => signerContract.cancelEscrow(cancelForm.escrowId),
                circleFunctionSignature: 'cancelEscrow(uint256)',
                circleParameters: [cancelForm.escrowId],
                pendingMessage: 'Open Circle to cancel the unfunded escrow...',
                successMessage: `Escrow #${cancelForm.escrowId} cancelled.`,
              })
            }}
          >
            <div className="panel__header">
              <div>
                <p className="section-label">Buyer</p>
                <h3>Cancel unfunded escrow</h3>
              </div>
            </div>
            <label>
              <span>Escrow ID</span>
              <input
                value={cancelForm.escrowId}
                onChange={(event) => setCancelForm({ escrowId: event.target.value })}
                inputMode="numeric"
                placeholder="0"
              />
            </label>
            <p className="hint">Only works while the escrow is still unfunded (Created state). No funds have moved yet.</p>
            <button type="submit" disabled={isBusy || !canUseActiveWrites || !isCorrectNetwork}>
              Cancel Escrow
            </button>
          </form>

          <form
            className="panel page-section page-section--manage"
            onSubmit={(event) => {
              event.preventDefault()
              void runEscrowAction({
                escrowId: fundForm.escrowId,
                browserWork: () => signerContract.fundEscrow(fundForm.escrowId),
                circleFunctionSignature: 'fundEscrow(uint256)',
                circleParameters: [fundForm.escrowId],
                pendingMessage: 'Open Circle to approve escrow funding...',
                successMessage: `Escrow #${fundForm.escrowId} funded successfully.`,
              })
            }}
          >
            <div className="panel__header">
              <div>
                <p className="section-label">Flow 3</p>
                <h3>Lock funds</h3>
              </div>
            </div>
            <label>
              <span>Escrow ID</span>
              <input
                value={fundForm.escrowId}
                onChange={(event) => setFundForm({ escrowId: event.target.value })}
                inputMode="numeric"
                placeholder="0"
              />
            </label>
            <button type="submit" disabled={isBusy || !canUseActiveWrites || !isCorrectNetwork}>
              Fund Escrow
            </button>
          </form>

          <form
            className="panel page-section page-section--manage"
            onSubmit={(event) => {
              event.preventDefault()
              void runEscrowAction({
                escrowId: releaseForm.escrowId,
                browserWork: () => signerContract.releaseFunds(releaseForm.escrowId),
                circleFunctionSignature: 'releaseFunds(uint256)',
                circleParameters: [releaseForm.escrowId],
                pendingMessage: 'Open Circle to release funds to the seller...',
                successMessage: `Escrow #${releaseForm.escrowId} released to seller.`,
              })
            }}
          >
            <div className="panel__header">
              <div>
                <p className="section-label">Flow 4</p>
                <h3>Send to seller</h3>
              </div>
            </div>
            <label>
              <span>Escrow ID</span>
              <input
                value={releaseForm.escrowId}
                onChange={(event) => setReleaseForm({ escrowId: event.target.value })}
                inputMode="numeric"
                placeholder="0"
              />
            </label>
            <button type="submit" disabled={isBusy || !canUseActiveWrites || !isCorrectNetwork}>
              Release Funds
            </button>
          </form>

          <form
            className="panel page-section page-section--manage"
            onSubmit={(event) => {
              event.preventDefault()
              void runEscrowAction({
                escrowId: refundForm.escrowId,
                browserWork: () => signerContract.refundBuyer(refundForm.escrowId),
                circleFunctionSignature: 'refundBuyer(uint256)',
                circleParameters: [refundForm.escrowId],
                pendingMessage: 'Open Circle to refund the buyer...',
                successMessage: `Escrow #${refundForm.escrowId} refunded to buyer.`,
              })
            }}
          >
            <div className="panel__header">
              <div>
                <p className="section-label">Flow 5</p>
                <h3>Return to buyer</h3>
              </div>
            </div>
            <label>
              <span>Escrow ID</span>
              <input
                value={refundForm.escrowId}
                onChange={(event) => setRefundForm({ escrowId: event.target.value })}
                inputMode="numeric"
                placeholder="0"
              />
            </label>
            <button type="submit" disabled={isBusy || !canUseActiveWrites || !isCorrectNetwork}>
              Refund Buyer
            </button>
          </form>

          <form
            className="panel page-section page-section--manage"
            onSubmit={(event) => {
              event.preventDefault()
              void runEscrowAction({
                escrowId: disputeForm.escrowId,
                browserWork: () => signerContract.openDispute(disputeForm.escrowId),
                circleFunctionSignature: 'openDispute(uint256)',
                circleParameters: [disputeForm.escrowId],
                pendingMessage: 'Open Circle to raise the dispute...',
                successMessage: `Dispute opened for escrow #${disputeForm.escrowId}.`,
              })
            }}
          >
            <div className="panel__header">
              <div>
                <p className="section-label">Flow 6</p>
                <h3>Open dispute</h3>
              </div>
            </div>
            <label>
              <span>Escrow ID</span>
              <input
                value={disputeForm.escrowId}
                onChange={(event) => setDisputeForm({ escrowId: event.target.value })}
                inputMode="numeric"
                placeholder="0"
              />
            </label>
            <button type="submit" disabled={isBusy || !canUseActiveWrites || !isCorrectNetwork}>
              Open Dispute
            </button>
          </form>

          <form
            className="panel page-section page-section--manage"
            onSubmit={(event) => {
              event.preventDefault()
              void runEscrowAction({
                escrowId: resolveForm.escrowId,
                browserWork: () => signerContract.resolveDispute(resolveForm.escrowId, resolveForm.releaseToSeller === 'seller'),
                circleFunctionSignature: 'resolveDispute(uint256,bool)',
                circleParameters: [resolveForm.escrowId, resolveForm.releaseToSeller === 'seller'],
                pendingMessage: 'Open Circle to resolve the dispute...',
                successMessage: `Dispute resolved for escrow #${resolveForm.escrowId}.`,
              })
            }}
          >
            <div className="panel__header">
              <div>
                <p className="section-label">Arbiter</p>
                <h3>Resolve dispute</h3>
              </div>
            </div>
            <label>
              <span>Escrow ID</span>
              <input
                value={resolveForm.escrowId}
                onChange={(event) => setResolveForm((current) => ({ ...current, escrowId: event.target.value }))}
                inputMode="numeric"
                placeholder="0"
              />
            </label>
            <label>
              <span>Send disputed funds to</span>
              <select
                value={resolveForm.releaseToSeller}
                onChange={(event) => setResolveForm((current) => ({ ...current, releaseToSeller: event.target.value }))}
              >
                <option value="seller">Seller</option>
                <option value="buyer">Buyer</option>
              </select>
            </label>
            <button type="submit" disabled={isBusy || !canUseActiveWrites || !isCorrectNetwork}>
              Resolve Dispute
            </button>
          </form>

          <form
            className="panel page-section page-section--manage"
            onSubmit={(event) => {
              event.preventDefault()
              void runEscrowAction({
                escrowId: timeoutVoteForm.escrowId,
                browserWork: () =>
                  signerContract.voteTimeoutResolution(
                    timeoutVoteForm.escrowId,
                    timeoutVoteForm.releaseToSeller === 'seller',
                  ),
                circleFunctionSignature: 'voteTimeoutResolution(uint256,bool)',
                circleParameters: [timeoutVoteForm.escrowId, timeoutVoteForm.releaseToSeller === 'seller'],
                pendingMessage: 'Open Circle to cast your timeout vote...',
                successMessage: `Timeout vote cast for escrow #${timeoutVoteForm.escrowId}.`,
              }).then(() => handleCheckTimeoutVoteStatus())
            }}
          >
            <div className="panel__header">
              <div>
                <p className="section-label">Buyer & Seller</p>
                <h3>Force resolve after timeout</h3>
              </div>
            </div>
            <label>
              <span>Escrow ID</span>
              <input
                value={timeoutVoteForm.escrowId}
                onChange={(event) => {
                  setTimeoutVoteForm((current) => ({ ...current, escrowId: event.target.value }))
                  setTimeoutVoteStatus(null)
                }}
                inputMode="numeric"
                placeholder="0"
              />
            </label>
            <label>
              <span>Send disputed funds to</span>
              <select
                value={timeoutVoteForm.releaseToSeller}
                onChange={(event) => setTimeoutVoteForm((current) => ({ ...current, releaseToSeller: event.target.value }))}
              >
                <option value="seller">Seller</option>
                <option value="buyer">Buyer</option>
              </select>
            </label>
            <p className="hint">
              Only usable {DISPUTE_TIMEOUT_LABEL} after a dispute is opened, if the arbiter still hasn't resolved it. Both
              buyer and seller must vote for the same outcome before funds move.
            </p>
            <button
              type="button"
              className="button-secondary"
              disabled={isTimeoutVoteStatusLoading || !timeoutVoteForm.escrowId.trim()}
              onClick={handleCheckTimeoutVoteStatus}
            >
              {isTimeoutVoteStatusLoading ? 'Checking...' : 'Check Current Votes'}
            </button>
            {timeoutVoteStatus ? (
              <p className="inline-note">
                Buyer voted:{' '}
                {timeoutVoteStatus.buyerVoted
                  ? timeoutVoteStatus.buyerReleaseToSeller
                    ? 'Release to seller'
                    : 'Refund buyer'
                  : 'Not yet'}
                {' · '}
                Seller voted:{' '}
                {timeoutVoteStatus.sellerVoted
                  ? timeoutVoteStatus.sellerReleaseToSeller
                    ? 'Release to seller'
                    : 'Refund buyer'
                  : 'Not yet'}
                {timeoutVoteStatus.unlocksAt ? (
                  <> · Unlocks {formatTimestamp(timeoutVoteStatus.unlocksAt)}</>
                ) : null}
              </p>
            ) : null}
            <button type="submit" disabled={isBusy || !canUseActiveWrites || !isCorrectNetwork}>
              Cast Timeout Vote
            </button>
          </form>

          <form className="panel page-section page-section--manage" onSubmit={handleLookup}>
            <div className="panel__header">
              <div>
                <p className="section-label">Inspect</p>
                <h3>Lookup escrow</h3>
              </div>
            </div>
            <label>
              <span>Escrow ID</span>
              <input
                value={lookupId}
                onChange={(event) => setLookupId(event.target.value)}
                inputMode="numeric"
                placeholder="0"
              />
            </label>
            <button type="submit" disabled={isBusy || !escrowContract}>
              Load Escrow
            </button>
          </form>
        </div>

        <div className="bottom-grid page-section page-section--manage">
          <section className="panel panel--status">
            <div className="panel__header">
              <div>
                <p className="section-label">Session</p>
                <h3>Live contract status</h3>
              </div>
            </div>
            <p className="status-line">{status}</p>
            {error ? <p className="error-line">{error}</p> : null}
            <div className="status-summary">
              <div>
                <span>Contract</span>
                <strong>{contractAddress ? shortenAddress(contractAddress) : 'Set contract'}</strong>
              </div>
              <div>
                <span>Explorer</span>
                <strong>
                  <a href={ARC_TESTNET.blockExplorerUrl} target="_blank" rel="noreferrer">
                    ArcScan
                  </a>
                </strong>
              </div>
              <div>
                <span>Busy</span>
                <strong>{isBusy ? 'Pending' : 'Idle'}</strong>
              </div>
            </div>
          </section>

          <section className="panel panel--status">
            <div className="panel__header">
              <div>
                <p className="section-label">Escrow Detail</p>
                <h3>Selected record</h3>
              </div>
            </div>
            {escrowRecord ? (
              <div className="record-grid">
                <div>
                  <span>ID</span>
                  <strong>#{escrowRecord.id}</strong>
                </div>
                <div>
                  <span>State</span>
                  <strong>{escrowRecord.state}</strong>
                </div>
                <div>
                  <span>Buyer</span>
                  <strong>
                    <a href={getExplorerUrl(`/address/${escrowRecord.buyer}`)} target="_blank" rel="noreferrer">
                      {shortenAddress(escrowRecord.buyer)}
                    </a>
                  </strong>
                </div>
                <div>
                  <span>Seller</span>
                  <strong>
                    <a href={getExplorerUrl(`/address/${escrowRecord.seller}`)} target="_blank" rel="noreferrer">
                      {shortenAddress(escrowRecord.seller)}
                    </a>
                  </strong>
                </div>
                <div>
                  <span>Arbiter</span>
                  <strong>
                    <a href={getExplorerUrl(`/address/${escrowRecord.arbiter}`)} target="_blank" rel="noreferrer">
                      {shortenAddress(escrowRecord.arbiter)}
                    </a>
                  </strong>
                </div>
                <div>
                  <span>Amount</span>
                  <strong>{formatTokenAmount(escrowRecord.amount, tokenDecimals)} {tokenSymbol}</strong>
                </div>
                {escrowRecord.state === 'Disputed' && escrowRecord.disputeOpenedAt ? (
                  <div>
                    <span>Timeout vote unlocks</span>
                    <strong>{formatTimestamp(escrowRecord.disputeOpenedAt + 7 * 24 * 60 * 60)}</strong>
                  </div>
                ) : null}
              </div>
            ) : (
              <p className="hint">Load an escrow ID to inspect buyer, seller, amount, and state.</p>
            )}
          </section>
        </div>

        <section className="faq-section page-section page-section--faq">
          <div className="faq-section__intro">
            <p className="section-label">FAQ</p>
            <h2>
              <SerifHeadingText text="How ArcEscrow works" />
            </h2>
          </div>
          <div className="faq-grid">
            <details className="panel faq-item">
              <summary>How does a seller use the app?</summary>
              <p>
                The seller connects a wallet, fills in the item title, description, and price, then
                generates a buyer link. That link carries the seller address and listing details so
                the buyer lands on a ready-to-use order page.
              </p>
            </details>
            <details className="panel faq-item">
              <summary>How does a buyer pay safely?</summary>
              <p>
                The buyer opens the seller link, reviews the order, and creates an escrow on Arc
                Network. After that, the buyer approves USDC and funds the escrow contract instead
                of sending funds directly to the seller.
              </p>
            </details>
            <details className="panel faq-item">
              <summary>What do approve, fund, release, and refund mean?</summary>
              <p>
                Approve gives the escrow contract permission to move the exact USDC amount. Fund
                locks the buyer&apos;s funds in the contract. Release sends the locked funds to the
                seller. Refund returns the locked funds to the buyer.
              </p>
            </details>
            <details className="panel faq-item">
              <summary>Why do I need the escrow ID?</summary>
              <p>
                Every escrow created onchain gets its own ID. The app uses that ID to load the
                escrow record and to run the next steps like approval, funding, release, refund, and
                inspection.
              </p>
            </details>
            <details className="panel faq-item">
              <summary>Who controls the escrow right now?</summary>
              <p>
                In the currently connected contract flow, the buyer creates the escrow, funds it,
                and can release or refund it. The seller prepares the listing link, but the escrow
                lifecycle itself is still buyer-controlled in this live version.
              </p>
            </details>
            <details className="panel faq-item">
              <summary>What network and token does ArcEscrow use?</summary>
              <p>
                This app is configured for Arc Testnet and settles with USDC. Users should connect
                an EVM wallet, switch to Arc Testnet, and make sure they hold enough test USDC to
                create and fund escrows.
              </p>
            </details>
            <details className="panel faq-item">
              <summary>Where do I get test USDC?</summary>
              <p>
                Use the Circle faucet at{' '}
                <a href="https://faucet.circle.com/" target="_blank" rel="noreferrer">
                  faucet.circle.com
                </a>{' '}
                to request test funds before creating or funding an escrow on Arc Testnet.
              </p>
            </details>
          </div>
        </section>

        <footer className="app-footer">
          <p className="app-footer__brand">ArcEscrow</p>
          <button
            type="button"
            className="app-footer__gradient"
            onClick={() => setIsPaletteSheetOpen(true)}
            aria-haspopup="dialog"
          >
            Gradient: {activePalette.name} · tap the swatch to change
          </button>
          <p>Developed by Vickman</p>
          <a
            className="social-link"
            href="https://x.com/stratton001"
            target="_blank"
            rel="noreferrer"
            aria-label="Vickman on X"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M18.901 2H21.98l-6.726 7.687L23.167 22h-6.194l-4.85-7.491L5.568 22H2.487l7.194-8.223L.833 2h6.351l4.384 6.919L18.901 2Zm-1.082 18.136h1.706L6.257 3.768H4.426L17.819 20.136Z"
                fill="currentColor"
              />
            </svg>
          </a>
        </footer>

        {isPaletteSheetOpen ? (
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Choose a gradient palette">
            <button
              type="button"
              className="sheet__backdrop"
              aria-label="Close palette picker"
              onClick={() => setIsPaletteSheetOpen(false)}
            />
            <section className="sheet__panel sheet__panel--palette">
              <div className="sheet__head">
                <div>
                  <p className="eyebrow">Cinematic gradients</p>
                  <h2>
                    Choose a <em className="serif-italic">gradient</em>
                  </h2>
                </div>
                <button
                  type="button"
                  className="sheet__close"
                  aria-label="Close palette picker"
                  title="Close"
                  onClick={() => setIsPaletteSheetOpen(false)}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </div>
              <div className="palette-grid" role="group" aria-label="Cinematic gradient palettes">
                {CINEMATIC_PALETTES.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className={`palette-option${palette === item.id ? ' palette-option--active' : ''}`}
                    aria-pressed={palette === item.id}
                    onClick={() => {
                      setPalette(item.id)
                      setIsPaletteSheetOpen(false)
                    }}
                  >
                    <span
                      className="palette-option__preview"
                      aria-hidden="true"
                      style={{ background: `linear-gradient(135deg, ${item.stops.join(', ')})` }}
                    />
                    <span className="palette-option__name">{item.name}</span>
                    <span className="palette-option__hex">{item.stops.join(' · ')}</span>
                  </button>
                ))}
              </div>
            </section>
          </div>
        ) : null}

        {isWalletSheetOpen && hasConnectedWallet ? (
          <div className="sheet" role="dialog" aria-modal="true" aria-label="Wallet account">
            <button
              type="button"
              className="sheet__backdrop"
              aria-label="Close wallet account"
              onClick={() => setIsWalletSheetOpen(false)}
            />
            <section className="sheet__panel sheet__panel--wallet">
              <div className="sheet__head">
                <div>
                  <p className="eyebrow">{walletMode === 'circle' ? 'Circle Wallet' : 'Browser Wallet'}</p>
                  <h2>{shortenAddress(activeWalletAddress)}</h2>
                </div>
                <button
                  type="button"
                  className="sheet__close"
                  aria-label="Close wallet account"
                  title="Close"
                  onClick={() => setIsWalletSheetOpen(false)}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </div>
              <dl className="ticket__rows">
                <div>
                  <dt>Balance</dt>
                  <dd>{walletBalanceLabel}</dd>
                </div>
                <div>
                  <dt>Network</dt>
                  <dd>{networkLabel}</dd>
                </div>
                <div>
                  <dt>Chain ID</dt>
                  <dd>{activeChainId || ARC_TESTNET.chainId}</dd>
                </div>
              </dl>
              <div className="sheet__actions">
                <button type="button" className="button-secondary" onClick={handleCopyWalletAddress}>
                  {hasCopiedWalletAddress ? 'Address copied' : 'Copy address'}
                </button>
                <button type="button" className="button-secondary" onClick={handleRefreshWallet}>
                  Refresh wallet
                </button>
                {hasConnectedWallet && !isCorrectNetwork && chainId ? (
                  <button type="button" className="button-accent" onClick={switchToArcTestnet} disabled={isBusy}>
                    Switch to Arc
                  </button>
                ) : null}
                <button type="button" className="button-danger" onClick={disconnectWallet}>
                  Disconnect
                </button>
              </div>
            </section>
          </div>
        ) : null}

        {isWalletModalOpen ? (
          <div className="wallet-modal" role="dialog" aria-modal="true" aria-label="Choose a wallet">
            <button
              type="button"
              className="wallet-modal__backdrop"
              aria-label="Close wallet modal"
              onClick={() => setIsWalletModalOpen(false)}
            />
            <section className="wallet-modal__panel">
              <button
                type="button"
                className="wallet-modal__close"
                aria-label="Close wallet modal"
                title="Close"
                onClick={() => setIsWalletModalOpen(false)}
              >
                <span aria-hidden="true">×</span>
              </button>

              <form className="wallet-modal__circle-card" onSubmit={handleCircleOtpSubmit}>
                <div className="wallet-modal__circle-head">
                  <div className="wallet-modal__circle-brand">
                    <span className="wallet-modal__circle-icon" aria-hidden="true">
                      <img src="/circle-wallet-logo.png" alt="" />
                    </span>
                    <div>
                      <strong>Circle Wallet</strong>
                      <span>Email + OTP · No seed phrase needed</span>
                    </div>
                  </div>
                  <span className="wallet-modal__recommended">Recommended</span>
                </div>

                <div className="wallet-modal__circle-entry">
                  <input
                    type="email"
                    value={circleEmail}
                    onChange={(event) => setCircleEmail(event.target.value)}
                    placeholder="you@email.com"
                    disabled={isBusy || circleFlowStep === 'verifying' || circleFlowStep === 'creating-wallet'}
                  />
                  <button type="submit" disabled={isBusy || !isCircleConfigured || circleFlowStep === 'otp-sent' || circleFlowStep === 'verifying'}>
                    Send Code
                  </button>
                </div>

                <div className="wallet-modal__circle-actions">
                  <button
                    type="button"
                    className="wallet-modal__circle-verify"
                    onClick={handleCircleVerifyOtp}
                    disabled={isBusy || !canOpenCircleVerifier}
                    title={canOpenCircleVerifier ? 'Open Circle verification' : 'Request a code first'}
                  >
                    {circleFlowStep === 'verifying' ? 'Waiting for Circle...' : 'Verify Code'}
                  </button>
                  <button
                    type="button"
                    className="button-secondary wallet-modal__circle-resend"
                    onClick={(event) => {
                      void handleCircleOtpSubmit(event, true)
                    }}
                    disabled={isBusy || !isCircleConfigured || !circleEmail.trim()}
                  >
                    Resend Code
                  </button>
                </div>

                {circlePendingChallengeId && circleSession && !circlePrimaryWallet ? (
                  <div className="wallet-modal__circle-actions">
                    <button
                      type="button"
                      className="wallet-modal__circle-verify"
                      onClick={handleCircleFinishWalletSetup}
                      disabled={isBusy}
                    >
                      {circleFlowStep === 'creating-wallet' && isBusy ? 'Opening Circle...' : 'Finish Wallet Setup'}
                    </button>
                  </div>
                ) : null}

                {circlePrimaryWallet ? (
                  <div className="wallet-modal__circle-wallet">
                    <div>
                      <span>Arc wallet</span>
                      <strong>{shortenAddress(circlePrimaryWallet.address)}</strong>
                    </div>
                    <div>
                      <span>USDC balance</span>
                      <strong>{circleWalletBalanceLabel || 'Available after Circle sync'}</strong>
                    </div>
                  </div>
                ) : null}

                <p className="wallet-modal__circle-note">
                  {circleMessage || (
                    isCircleConfigured
                      ? 'Request a code, check your email inbox, then tap Verify Code to enter it in Circle’s secure window.'
                      : 'Add VITE_CIRCLE_APP_ID and CIRCLE_API_KEY to activate the real Circle flow.'
                  )}
                </p>
              </form>

              <div className="wallet-modal__divider">
                <span>Or use EVM wallet</span>
              </div>

              <div className="wallet-modal__options">
                {WALLET_CONNECT_OPTIONS.map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className="wallet-option"
                    onClick={() => handleWalletOption(option.action)}
                  >
                    <div className="wallet-option__icon" aria-hidden="true">
                      {renderWalletOptionIcon(option.icon)}
                    </div>
                    <div className="wallet-option__copy">
                      <strong>{option.label}</strong>
                      <span>{option.helper}</span>
                    </div>
                    <span className="wallet-option__arrow" aria-hidden="true">&rarr;</span>
                  </button>
                ))}
              </div>

              <p className="wallet-modal__footnote">
                Connects to Arc Testnet · USDC settlement · Circle email login and browser wallets both work in this build
              </p>
            </section>
          </div>
        ) : null}
        </section>
      </div>
    </main>
  )
}

export default App


