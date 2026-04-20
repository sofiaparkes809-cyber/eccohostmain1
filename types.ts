
// Generic type for any content structure
export type ContentValue = string | number | boolean | null | undefined | ContentObject | ContentArray;
export interface ContentObject { [key: string]: ContentValue }
export interface ContentArray extends Array<ContentValue> {}

// --- Global Config for Widget Mode ---
declare global {
    interface Window {
        EccohostConfig?: {
            whmcsUrl?: string;
            apiUrl?: string;
            themeColor?: string;
            user?: {
                name: string;
                email: string;
            };
        };
    }
}

// --- Dynamic Element Types ---

export interface ContentButton {
    text: string;
    url?: string;
    show: boolean; // Controls visibility
    variant?: 'primary' | 'secondary' | 'outline';
}

export interface ReviewItem {
    name: string;
    role: string;
    avatar: string;
    text: string;
    stars: number;
}

export interface TldItem {
    extension: string;
    price: string;
    renewalPrice?: string;
    transferPrice?: string;
    freeWithYearly?: boolean;
}

export interface FeatureItem {
    icon: string;
    title: string;
    desc: string;
}

export interface PricingPlan {
    name: string;
    description: string;
    monthlyPrice: string;
    yearlyPrice: string;
    renewalMonthlyPrice?: string;
    renewalYearlyPrice?: string;
    features: string[];
    isPopular?: boolean;
    buttonText: string;
    buttonUrl: string; // Added URL field
}

export interface MetricItem {
    label: string;
    value: string;
    desc?: string; // Optional description
    width?: string; // For progress bars
}

export interface FaqItem {
    q: string;
    a: string;
}

export interface AppItem {
    name: string;
    icon: string; // FontAwesome class suffix
}

export interface TechSpecList {
    title: string;
    icon: string;
    items: string[];
}

export interface SupportItem {
    icon: string;
    title: string;
    desc: string;
    url: string;
}

export interface SupportTopic {
    icon: string;
    title: string;
    desc: string;
    url?: string; // Added URL field
    isFab?: boolean; // For brand icons like WordPress
}

export interface ArticleItem {
    title: string;
    url: string;
}

export interface ContactInfoItem {
    icon: string;
    title: string;
    text: string;
}

export interface SocialLink {
    icon: string;
    url: string;
}

// --- Navigation & Notification Types ---

export interface NotificationBar {
    show: boolean;
    text: string;
    linkUrl?: string;
    linkText?: string;
    backgroundColor?: string;
    expiryDate?: string; // ISO Date String
}

// New Dynamic Menu Structure
export interface MenuItem {
    id: string;
    type: 'link' | 'dropdown';
    label: string;
    url?: string; // For 'link' type
    columns?: number; // For 'dropdown' type (visual layout)
    children?: SubMenuItem[]; // For 'dropdown' type
}

export interface SubMenuItem {
    text: string;
    url: string;
    icon?: string;
    desc?: string;      
    priceText?: string; 
}

// --- Footer Structures ---
export interface FooterLink {
    text: string;
    url: string;
}

export interface FooterColumn {
    title: string;
    links: FooterLink[];
}

// --- LIVE CHAT TYPES ---
export interface ChatAttachment {
    type: 'image';
    url: string; // Base64 or URL
    name: string;
}

export interface ChatMessage {
    id: string;
    text: string;
    sender: 'user' | 'agent' | 'system';
    timestamp: number;
    attachment?: ChatAttachment;
}

export interface ChatSession {
    id: string;
    customerName: string;
    customerEmail?: string; 
    agentName?: string; 
    status: 'waiting' | 'active' | 'ended';
    messages: ChatMessage[];
    lastUpdated: number;
    unreadCount: number; 
    typing?: {
        user?: boolean;
        agent?: boolean;
    };
}

// --- Page Structures ---

export interface SecuritySection {
    title: string;
    subtitle: string;
    items: FeatureItem[];
    button?: ContentButton;
}

export interface HomeState {
    hero: {
        titlePart1: string;
        titleHighlight: string;
        subtitle: string;
        searchPlaceholder: string;
        searchButtonText: string;
        tlds: TldItem[];
        stats: MetricItem[];
    };
    pricing: {
        title: string;
        subtitle: string;
        toggleMonthly: string;
        toggleYearly: string;
        plans: PricingPlan[];
    };
    features: {
        title: string;
        subtitle: string;
        items: FeatureItem[];
    };
    reviews: {
        title: string;
        subtitle: string;
        items: ReviewItem[];
    };
    security: SecuritySection;
    tabbedFeatures: {
        title: string;
        subtitle: string;
        tab1Label: string;
        tab2Label: string;
        generalFeatures: FeatureItem[];
        technicalFeatures: TechSpecList[];
    };
    performance: {
        title: string;
        subtitle: string;
        metrics: { icon: string; title: string; desc: string }[];
        graph: MetricItem[];
    };
    cta: {
        title: string;
        subtitle: string;
        primaryBtn: ContentButton;
        secondaryBtn: ContentButton;
    };
}

export interface HostingPageState {
    hero: {
        badge?: string;
        title: string;
        subtitle: string;
        highlights?: { icon: string; text: string }[];
        primaryBtn: ContentButton;
        secondaryBtn?: ContentButton;
    };
    pricing: {
        title: string;
        subtitle: string;
        plans: PricingPlan[];
    };
    features: {
        title: string;
        subtitle: string;
        items: FeatureItem[];
    };
    security?: SecuritySection;
    migration?: {
        title: string;
        subtitle: string;
        desc: string;
        features: { icon: string; title: string; desc: string }[];
        button: ContentButton;
    };
    technical?: {
        title: string;
        subtitle: string;
        specs?: string[]; 
        detailedGroups?: TechSpecList[];
    };
    applications?: {
        title: string;
        subtitle: string;
        apps: AppItem[];
    };
    // VPS Specific
    osSection?: {
        title: string;
        subtitle: string;
        items: { name: string; icon: string }[];
    };
    locations?: {
        title: string;
        subtitle: string;
        items: { city: string; country: string; flag: string }[];
    };
    management?: {
        title: string;
        subtitle: string;
        levels: { title: string; price: string; features: string[] }[];
    };
    // Reseller Specific
    whiteLabel?: {
        title: string;
        subtitle: string;
        features: FeatureItem[];
    };
    whmcs?: {
        title: string;
        subtitle: string;
        image: string; // placeholder for image url logic
    };
    steps?: {
        title: string;
        subtitle: string;
        items: { step: string; title: string; desc: string }[];
    };
    faq?: {
        title: string;
        subtitle: string;
        items: FaqItem[];
    };
    cta: {
        title: string;
        subtitle: string;
        primaryBtn: ContentButton;
        secondaryBtn?: ContentButton; // Added secondary support
    };
}

export interface SupportState {
    title: string;
    items: SupportItem[];
    topics: SupportTopic[]; // New editable topics
    popularArticles: ArticleItem[];
}

export interface ContactState {
    header: {
        title: string;
        subtitle: string;
    };
    info: {
        title: string;
        subtitle: string;
        details: ContactInfoItem[];
        socialTitle: string;
        socialLinks: SocialLink[];
    };
}

// New Types for Terms & Refund
export interface TermsState {
    header: {
        title: string;
        subtitle: string;
    };
    sections: {
        title: string;
        content: string; // HTML or Markdown string
    }[];
}

export interface RefundPolicyState {
    header: {
        title: string;
        subtitle: string;
    };
    intro: {
        title: string;
        text: string;
    };
    sections: {
        icon: string;
        title: string;
        text: string;
        iconColor?: string; // e.g. 'text-red-500'
    }[];
    footer: {
        text: string;
        buttonText: string;
        buttonUrl: string;
    }
}

// --- WHMCS Admin Module Types ---

export interface IpLogEntry {
    ip: string;
    timestamp: number;
}

export interface Client {
    id: string;
    firebaseUid?: string;
    name: string;
    email: string;
    phone?: string;
    company?: string;
    address?: string;
    city?: string;
    country?: string;
    postalCode?: string;
    status: 'active' | 'inactive' | 'suspended';
    createdAt: number;
    notes?: string;
    lastLoginIp?: string;
    lastLoginAt?: number;
    ipLogs?: IpLogEntry[];
}

export interface UpgradeRequest {
    id: string;
    serviceId: string;
    clientId: string;
    clientName: string;
    domain: string;
    currentPlanName: string;
    currentBillingCycle: string;
    currentPrice: number;
    newPlanName: string;
    newProductId: string;
    newBillingCycle: string;
    newPrice: number;
    reason?: string;
    status: 'pending' | 'approved' | 'rejected';
    requestedAt: number;
    processedAt?: number;
    adminNotes?: string;
    invoiceId?: string;
    invoiceNumber?: string;
    amountDue?: number;
}

export type ServiceType = 'shared' | 'wordpress' | 'reseller' | 'vps' | '20i';

export interface Server {
    id: string;
    name: string;
    type: 'whm' | '20i';
    host?: string;
    token: string;
    defaultPackage?: string;
    defaultNameservers?: string;
    cpguardEnabled?: boolean;
    cpguardApiKeyEnv?: string;
    cpguardProxyUser?: string;
    cpguardProxyDomain?: string;
}

export interface HostingService {
    id: string;
    clientId: string;
    clientName: string;
    planName: string;
    domain: string;
    price: number;
    billingCycle: 'monthly' | 'quarterly' | 'semi-annually' | 'annually' | 'biennially' | 'triennially';
    status: 'active' | 'suspended' | 'cancelled' | 'pending' | 'expired';
    startDate: string;
    expiryDate: string;
    notes?: string;
    createdAt: number;
    productId?: string;
    whmPackage?: string;
    cpanelUsername?: string;
    cpanelPassword?: string;
    cpanelServer?: string;
    cpanelProvisioned?: boolean;
    cancelledAt?: number;
    cancellationReason?: string;
    wpAdminUsername?: string;
    wpAdminPassword?: string;
    isReseller?: boolean;
    serviceType?: ServiceType;
    serverId?: string;
    twentyiPackageId?: string;
    wpPackageId?: string;
    planType?: string;
    freeDomainClaimed?: boolean;
    freeDomainEligible?: boolean;
}

export interface BankTransfer {
    bankName: string;
    accountName: string;
    accountNumber: string;
    iban?: string;
    swift?: string;
    currency: string;
    instructions?: string;
}

export interface WhmConfig {
    host: string;
    token: string;
    defaultPackage: string;
    defaultNameservers: string;
    bankTransfer?: BankTransfer;
}

export interface CancellationRequest {
    id: string;
    type: 'service' | 'domain';
    serviceId?: string;
    domainId?: string;
    clientId: string;
    clientName: string;
    itemName: string;
    domain: string;
    cpanelUsername?: string;
    reason: string;
    cancelType: 'immediate' | 'end-of-period';
    status: 'pending' | 'processed' | 'cancelled';
    requestedAt: number;
    processedAt?: number;
    notes?: string;
}

export interface PromoCode {
    code: string;
    type: 'percent' | 'fixed';
    value: number;
    active: boolean;
    maxUses?: number;
    usedCount: number;
    expiresAt?: string;
    description?: string;
}

// --- Cart System ---
export interface CartItem {
    id: string;
    type: 'hosting' | 'domain' | 'domain-transfer';
    name: string;
    planType?: string;
    productId?: string;
    whmPackage?: string;
    billingCycle: 'monthly' | 'quarterly' | 'semi-annually' | 'annually';
    priceUsd: number;
    renewalPriceUsd?: number;
    domain?: string;
    eppCode?: string;
    tld?: string;
    domainAction?: 'register' | 'transfer' | 'use-existing';
    isFree?: boolean;
    freeDomainAnnual?: boolean;
}

export interface OrderCartItem {
    id: string;
    type: 'hosting' | 'domain' | 'domain-transfer';
    name: string;
    planType?: string;
    billingCycle?: string;
    priceLocal: number;
    domain?: string;
    domainAction?: string;
    eppCode?: string;
}

export interface Order {
    id: string;
    orderNumber: string;
    planName: string;
    planType: string;
    productId?: string;
    whmPackage?: string;
    price: number;
    billingCycle: 'monthly' | 'quarterly' | 'semi-annually' | 'annually' | 'biennially' | 'triennially';
    domain: string;
    domainAction: 'register' | 'transfer' | 'use-existing';
    clientId?: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    company?: string;
    address: string;
    city: string;
    country: string;
    postalCode: string;
    notes?: string;
    adminNotes?: string;
    status: 'pending' | 'approved' | 'provisioned' | 'cancelled';
    invoiceId?: string;
    invoiceNumber?: string;
    serviceId?: string;
    serviceIds?: string[];
    cartItems?: OrderCartItem[];
    createdAt: number;
}

export interface Product {
    id: string;
    name: string;
    type: 'shared' | 'reseller' | 'wordpress' | 'vps' | 'cloud' | 'dedicated' | 'other';
    description: string;
    whmPackage: string;
    wpPackageId?: string;
    status: 'active' | 'inactive';
    pricing: {
        monthly: number;
        quarterly: number;
        semiAnnually: number;
        annually: number;
        biannually: number;
        triannually: number;
    };
    specs: {
        diskSpace: string;
        bandwidth: string;
        databases: string;
        emailAccounts: string;
        domains: string;
        subdomains: string;
        ftpAccounts: string;
        sslCertificate: boolean;
        freeDomainAnnual?: boolean;
    };
    features: string[];
    autoProvision: boolean;
    createdAt: number;
    isPopular?: boolean;
    displayOnHomePage?: boolean;
    sortOrder?: number;
    buttonText?: string;
}

export interface InvoiceItem {
    description: string;
    amount: number;
}

export interface Invoice {
    id: string;
    invoiceNumber: string;
    clientId: string;
    clientName: string;
    clientAddress?: string;
    clientCity?: string;
    clientCountry?: string;
    clientPostalCode?: string;
    items: InvoiceItem[];
    total: number;
    currency?: string;
    status: 'unpaid' | 'paid' | 'overdue' | 'cancelled';
    dueDate: string;
    paidDate?: string;
    notes?: string;
    serviceId?: string;
    createdAt: number;
}

export interface TicketReply {
    id: string;
    sender: 'client' | 'admin';
    senderName: string;
    message: string;
    createdAt: number;
    attachments?: string[]; // Firebase Storage download URLs
}

export interface SupportTicket {
    id: string;
    ticketNumber: string;
    subject: string;
    clientName: string;
    clientEmail: string;
    department: 'General' | 'Billing' | 'Technical' | 'Sales' | 'Abuse';
    priority: 'low' | 'medium' | 'high' | 'urgent';
    status: 'open' | 'answered' | 'customer-reply' | 'closed';
    message: string;
    replies: TicketReply[];
    createdAt: number;
    updatedAt: number;
}

export interface DnsRecord {
    id: string;
    type: 'A' | 'AAAA' | 'CNAME' | 'MX' | 'TXT' | 'NS' | 'SRV' | 'CAA';
    name: string;
    value: string;
    ttl: number;
    priority?: number;
    createdAt: number;
}

export interface Domain {
    id: string;
    domain: string;
    clientId: string;
    clientName: string;
    registrar: string;
    registrationDate: string;
    expiryDate: string;
    nameservers: string;
    status: 'active' | 'expired' | 'expiring-soon' | 'transferred' | 'pending' | 'pending-transfer';
    autoRenew: boolean;
    notes?: string;
    createdAt: number;
    ns1?: string;
    ns2?: string;
    ns3?: string;
    ns4?: string;
    locked?: boolean;
    whoisPrivacy?: boolean;
    eppCode?: string;
    ipAddress?: string;
    dnsRecords?: Record<string, DnsRecord>;
    orderId?: string;
}

// The Main State Structure
export interface ContentState {
    metadata: {
        lastPublished: number;
        version: string;
    };
    global: {
        whmcsUrl: string; 
        notificationBar?: NotificationBar; 
        topBar: {
            phone: string;
            whatsapp: string;
            loginText: string;
            loginUrl: string; 
            registerText: string;
            registerUrl: string; 
        };
        navigation: {
            logoText: string; 
            logoUrl: string;  
            mainMenu: MenuItem[];
            clientAreaBtn?: { text: string, url: string };
        };
        footer: {
            logoText: string; // Specific Footer Logo Text
            logoUrl: string;  // Specific Footer Logo URL
            companyDesc: string;
            address: string;
            phone: string;
            email: string;
            copyright: string;
            socialLinks: SocialLink[]; // Editable social links
            columns: FooterColumn[]; // Editable link columns (Services, Support, etc.)
        }
    };
    home: HomeState;
    wordpressHosting: HostingPageState;
    sharedHosting: HostingPageState;
    cloudHosting: HostingPageState; 
    vpsHosting: HostingPageState;
    resellerHosting: HostingPageState; 
    domains: any;
    support: SupportState;
    contact: ContactState;
    about: any;
    terms: TermsState;
    refundPolicy: RefundPolicyState;
    [key: string]: any; 
}
