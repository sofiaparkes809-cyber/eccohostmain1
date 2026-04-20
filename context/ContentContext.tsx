import React, { createContext, useContext, useState, useEffect } from 'react';
import { ContentState } from '../types';
import { db } from '../firebaseConfig';
import { ref, onValue, set, get } from 'firebase/database';

// BASE DEFAULT STATE
const baseDefaultState: ContentState = {
    metadata: {
        lastPublished: Date.now(),
        version: "1.0.0"
    },
    global: {
        whmcsUrl: "https://www.eccohost.com/securedlogin", 
        notificationBar: {
            show: true, 
            text: "🎉 Limited Time Offer: Get 50% OFF on all VPS plans! Use code: VPS50",
            linkText: "Claim Offer",
            linkUrl: "/vps-hosting",
            backgroundColor: "#2DB851",
            expiryDate: "2024-12-31T23:59:59" 
        },
        topBar: {
            phone: "+1234567890",
            whatsapp: "Live Chat Support",
            loginText: "Login",
            loginUrl: "https://eccohost.com/securedlogin/index.php?rp=/login",
            registerText: "Register",
            registerUrl: "https://eccohost.com/securedlogin/register.php"
        },
        navigation: {
            logoText: "Eccohost",
            logoUrl: "", 
            mainMenu: [
                { id: "home", type: "link", label: "Home", url: "/" },
                { 
                    id: "hosting", 
                    type: "dropdown", 
                    label: "Hosting", 
                    columns: 2,
                    children: [
                        { text: "Shared Hosting", url: "/shared-hosting", icon: "server", priceText: "$0.90", desc: "Start at" },
                        { text: "Cloud Hosting", url: "/cloud-hosting", icon: "cloud", priceText: "$9.99", desc: "Start at" },
                        { text: "VPS Hosting", url: "/vps-hosting", icon: "box", priceText: "$15.00", desc: "Start at" },
                        { text: "WordPress", url: "/wordpress-hosting", icon: "wordpress", priceText: "$0.54", desc: "Start at" },
                        { text: "Reseller", url: "/reseller-hosting", icon: "tachometer-alt", priceText: "$19.99", desc: "Start at" }
                    ]
                },
                { id: "domains", type: "link", label: "Domains", url: "/domains" },
                { 
                    id: "support", 
                    type: "dropdown", 
                    label: "Support", 
                    children: [
                        { text: "Submit Request", url: "/support", icon: "comments", desc: "We respond quickly" }
                    ]
                },
                { 
                    id: "about", 
                    type: "dropdown", 
                    label: "About", 
                    children: [
                        { text: "Contact Us", url: "/contact", icon: "envelope", desc: "Get in touch" },
                        { text: "About Us", url: "/about", icon: "users", desc: "Our story" }
                    ]
                }
            ],
            clientAreaBtn: { text: "Client Area", url: "https://www.eccohost.com/securedlogin/clientarea.php" }
        },
        footer: {
            logoText: "Eccohost",
            logoUrl: "", 
            companyDesc: "Providing reliable web hosting solutions since 2010 with cutting-edge technology and exceptional customer support.",
            address: "123 Hosting Street, Tech City, TC 10101",
            phone: "+1 (555) 123-4567",
            email: "support@eccohost.com",
            copyright: "2023 Eccohost. All rights reserved.",
            socialLinks: [
                { icon: 'facebook-f', url: '#' },
                { icon: 'twitter', url: '#' },
                { icon: 'instagram', url: '#' },
                { icon: 'linkedin-in', url: '#' }
            ],
            columns: [
                {
                    title: "Services",
                    links: [
                        { text: 'Shared Hosting', url: '/shared-hosting' },
                        { text: 'Cloud Hosting', url: '/cloud-hosting' },
                        { text: 'WordPress Hosting', url: '/wordpress-hosting' },
                        { text: 'VPS Hosting', url: '/vps-hosting' },
                        { text: 'Reseller Hosting', url: '/reseller-hosting' }
                    ]
                },
                {
                    title: "Support",
                    links: [
                        { text: 'Terms & Conditions', url: '/terms' },
                        { text: 'Refund Policy', url: '/refund-policy' },
                        { text: 'Knowledge Base', url: 'https://www.eccohost.com/securedlogin/index.php?rp=/knowledgebase' },
                        { text: 'Support Tickets', url: '/contact' },
                        { text: 'Community Forums', url: '#' }
                    ]
                }
            ]
        }
    },
    home: {
        hero: {
            titlePart1: "Powerful Web Hosting Made",
            titleHighlight: "Simple",
            subtitle: "Blazing fast, secure, and reliable hosting solutions for your website with 99.9% uptime guarantee.",
            searchPlaceholder: "Find your perfect domain name...",
            searchButtonText: "Search",
            tlds: [
                { extension: ".com", price: "$9.99",  renewalPrice: "$11.99", transferPrice: "", freeWithYearly: true },
                { extension: ".pk",  price: "$12.99", renewalPrice: "$14.99", transferPrice: "", freeWithYearly: false },
                { extension: ".net", price: "$12.99", renewalPrice: "$14.99", transferPrice: "", freeWithYearly: false },
                { extension: ".org", price: "$10.99", renewalPrice: "$12.99", transferPrice: "", freeWithYearly: false },
                { extension: ".io",  price: "$39.99", renewalPrice: "$42.99", transferPrice: "", freeWithYearly: false },
                { extension: ".co",  price: "$24.99", renewalPrice: "$26.99", transferPrice: "", freeWithYearly: false }
            ],
            stats: [
                { label: "Server Response", value: "120ms", width: "90%" },
                { label: "Page Load Time", value: "0.8s", width: "85%" },
                { label: "Uptime", value: "99.98%", width: "99%" }
            ]
        },
        pricing: {
            title: "Simple, Transparent Pricing",
            subtitle: "No hidden fees, no surprises. Choose the plan that works best for you.",
            toggleMonthly: "Monthly",
            toggleYearly: "Yearly",
            plans: [
                {
                    name: "Grow",
                    description: "For Startup Websites",
                    monthlyPrice: "$0.90",
                    yearlyPrice: "$0.72",
                    renewalMonthlyPrice: "$0.90",
                    renewalYearlyPrice: "$0.72",
                    features: ["5 Webistes Hosted", "50 GB SSD Storage", "AutoBackup & Storage", "Free CDN", "Free SSL Certificate", "Free Malware Protection", "50 Email Accounts", "50 MySQL Databases", "Unlimited Subdomains", "Free App Installs"],
                    isPopular: false,
                    buttonText: "Get Started",
                    buttonUrl: "/order?plan=Grow&monthly=0.90&yearly=0.72&type=shared"
                },
                {
                    name: "Popular",
                    description: "For Medium Websites",
                    monthlyPrice: "$1.35",
                    yearlyPrice: "$1.08",
                    renewalMonthlyPrice: "$1.35",
                    renewalYearlyPrice: "$1.08",
                    features: ["10 Webistes Hosted", "100 GB SSD Storage", "AutoBackup & Storage", "Free CDN", "Free SSL Certificate", "Free Malware Protection", "100 Email Accounts", "100 MySQL Databases", "Unlimited Subdomains", "Free App Installs"],
                    isPopular: true,
                    buttonText: "Get Started",
                    buttonUrl: "/order?plan=Popular&monthly=1.35&yearly=1.08&type=shared"
                },
                {
                    name: "Business",
                    description: "For Business Websites",
                    monthlyPrice: "$1.64",
                    yearlyPrice: "$1.31",
                    renewalMonthlyPrice: "$1.64",
                    renewalYearlyPrice: "$1.31",
                    features: ["Unlimited Webistes Hosted", "Unlimited SSD Storage", "AutoBackup & Storage", "Free CDN", "Free SSL Certificate", "Free Malware Protection", "Unlimited Email Accounts", "Unlimited MySQL Databases", "Unlimited Subdomains", "Free App Installs"],
                    isPopular: false,
                    buttonText: "Get Started",
                    buttonUrl: "/order?plan=Business&monthly=1.64&yearly=1.31&type=shared"
                }
            ]
        },
        features: {
            title: "Why Choose Eccohost?",
            subtitle: "We provide cutting-edge hosting solutions with exceptional performance and support",
            items: [
                { icon: "rocket", title: "Lightning Fast", desc: "NVMe SSD-powered servers ensure your website loads in milliseconds with LiteSpeed technology." },
                { icon: "shield-alt", title: "Secure & Reliable", desc: "Advanced security measures including DDoS protection, malware scanning, and automated backups." },
                { icon: "headset", title: "24/7 Support", desc: "Our expert support team is available round the clock via live chat, phone, and ticket system." },
                { icon: "cloud-upload-alt", title: "Easy Migration", desc: "Free website migration service. Our experts will move your site seamlessly without downtime." }
            ]
        },
        reviews: {
            title: "Trusted by Developers & Businesses",
            subtitle: "See what our customers have to say about their experience with Eccohost",
            items: [
                { name: "Sarah Jenkins", role: "Creative Director", avatar: "https://randomuser.me/api/portraits/women/44.jpg", text: "Eccohost transformed our agency's workflow. The speed is unmatched and the support team is genuinely helpful.", stars: 5 },
                { name: "Michael Chen", role: "Full Stack Developer", avatar: "https://randomuser.me/api/portraits/men/32.jpg", text: "Finally a host that speaks my language. SSH access, Git integration, and Node.js support right out of the box.", stars: 5 },
                { name: "Jessica Williams", role: "E-commerce Owner", avatar: "https://randomuser.me/api/portraits/women/68.jpg", text: "Since switching to their VPS, our checkout conversion rate increased by 20% due to faster load times.", stars: 5 },
                { name: "David Miller", role: "Tech Blogger", avatar: "https://randomuser.me/api/portraits/men/86.jpg", text: "I've reviewed dozens of hosts, and Eccohost consistently ranks at the top for performance per dollar.", stars: 4 },
                { name: "Emily Davis", role: "Startup Founder", avatar: "https://randomuser.me/api/portraits/women/17.jpg", text: "Scalability was our main concern. Upgrading our plan took literally one click during our launch traffic spike.", stars: 5 }
            ]
        },
        security: {
            title: "Advanced Security",
            subtitle: "Protect your website with enterprise-grade security features",
            items: [
                { icon: "lock", title: "Free SSL Certificates", desc: "All hosting plans include free Let's Encrypt SSL certificates to encrypt data and boost SEO." },
                { icon: "shield-virus", title: "Malware Scanning", desc: "Automated daily malware scans with immediate alerts and one-click removal tools." },
                { icon: "cloud-download-alt", title: "Automated Backups", desc: "Daily automated backups with 30-day retention. Restore your site with one click." }
            ],
            button: {
                text: "Explore Security Features",
                url: "/contact",
                show: true
            }
        },
        tabbedFeatures: {
            title: "Best Hosting Features For You",
            subtitle: "These features come standard in all of our hosting plans.",
            tab1Label: "Features",
            tab2Label: "Technical Features",
            generalFeatures: [
                { icon: "tachometer-alt", title: "Custom Control Panel", desc: "Our intuitive control panel gives you admin access to all of your hosting products easily." },
                { icon: "users", title: "Real-Life Human Beings", desc: "Tech veterans, geeks, and nerds are all standing by to optimize your experience." },
                { icon: "mouse-pointer", title: "1-Click Installer", desc: "No need to dig into documentation. Simply install web apps like WordPress, Joomla! with one click." },
                { icon: "chart-line", title: "100% Uptime Guarantee", desc: "With multiple datacenter locations, redundant cooling, emergency generators and monitoring." },
                { icon: "hdd", title: "Solid State Drives (NVMe)", desc: "With NVMe, your website, caching, and database queries are faster by our calculations." },
                { icon: "trophy", title: "Award-Winning Support", desc: "No question is too simple, or too complex for our team of experts. Synergistically synergize." }
            ],
            technicalFeatures: [
                { 
                    title: "Web Hosting Features", 
                    icon: "hdd",
                    items: ["Up to 4CPU / 6GB RAM", "Litespeed with LSCache", "Free Daily Backups", "99.9% Uptime Guarantee", "30-Day Money-Back Guarantee"]
                },
                { 
                    title: "cPanel Control Panel", 
                    icon: "tachometer-alt",
                    items: ["Latest cPanel Control Panel", "Softaculous Auto-Installer", "PHP Version Selector", "SSH / Terminal Enabled", "Hotlink Protection"]
                },
                { 
                    title: "Web Applications", 
                    icon: "server",
                    items: ["WordPress Optimized", "WHMCS", "Drupal", "OpenCart", "WooCommerce"]
                },
                 { 
                    title: "Email Features", 
                    icon: "envelope",
                    items: ["Unlimited POP3/SMTP", "WebMail Access", "IMAP Support", "SpamAssassin", "Unlimited Aliases"]
                },
                 { 
                    title: "Developer Friendly", 
                    icon: "code",
                    items: ["Python App Setup", "Node.js App Setup", "Ruby App Setup", "Git Integration", "WP-CLI Access"]
                },
                { 
                    title: "Security Features", 
                    icon: "lock",
                    items: ["Free SSL Certificates", "DDoS Protection", "Malware Scanning", "ModSecurity", "Two-Factor Auth"]
                }
            ]
        },
        performance: {
            title: "Unbeatable Performance",
            subtitle: "Our infrastructure is optimized for maximum speed and reliability with global data centers and advanced caching.",
            metrics: [
                { icon: "bolt", title: "Global CDN", desc: "Content delivered from the nearest server for lightning-fast load times worldwide." },
                { icon: "database", title: "NVMe SSD Storage", desc: "Up to 7x faster than traditional SSD drives for optimal database performance." },
                { icon: "server", title: "LiteSpeed Web Server", desc: "High-performance server technology that outperforms Apache and Nginx." }
            ],
            graph: [
                { label: "Server Response", value: "120ms", width: "90%" },
                { label: "Page Load Time", value: "0.8s", width: "85%" },
                { label: "Uptime", value: "99.98%", width: "99%" }
            ]
        },
        cta: {
            title: "Ready to Get Started?",
            subtitle: "Join thousands of satisfied customers and launch your website today with our 30-day money-back guarantee",
            primaryBtn: { text: "Get Started Now", show: true, url: "/shared-hosting" },
            secondaryBtn: { text: "Contact Sales", show: true, url: "/contact" }
        }
    },
    wordpressHosting: {
        hero: {
            badge: "Managed WordPress • 99.9% Uptime",
            title: "Managed WordPress Hosting",
            subtitle: "Fully managed WordPress on OpenLiteSpeed with LiteSpeed Cache, Redis, and WP-CLI. Lightning-fast, secure, and expertly maintained so you can focus on growing your business.",
            highlights: [
                { icon: "bolt", text: "0.8s Load Time" },
                { icon: "shield-alt", text: "Malware Protection" },
                { icon: "sync", text: "Auto Updates" },
                { icon: "cloud", text: "Daily Backups" }
            ],
            primaryBtn: { text: "Get Started Now", show: true, url: "#plans" },
            secondaryBtn: { text: "Watch Demo", show: true, url: "/wordpress-hosting" }
        },
        pricing: {
            title: "Managed WordPress Hosting Plans",
            subtitle: "Every plan includes 10 GB NVMe SSD per website, unlimited bandwidth, free SSL, and WP-CLI access",
            plans: [
                {
                    name: "Starter",
                    description: "Perfect for personal sites & small projects",
                    monthlyPrice: "$4.99",
                    yearlyPrice: "$3.99",
                    renewalMonthlyPrice: "$4.99",
                    renewalYearlyPrice: "$3.99",
                    isPopular: false,
                    buttonText: "Get Started",
                    sites: 5,
                    diskGB: 50,
                    databases: 25,
                    phpWorkers: 15,
                    phpMemoryMB: 256,
                    phpMaxExecSec: 60,
                    uploadSizeMB: 64,
                    backups: "Weekly",
                    staging: false,
                    cdn: false,
                    redis: false,
                    prioritySupport: false,
                    features: [
                        "5 WordPress Websites",
                        "50 GB NVMe SSD Storage",
                        "Unlimited Bandwidth",
                        "25 MySQL Databases",
                        "Unlimited Subdomains",
                        "15 PHP Workers",
                        "256 MB PHP Memory",
                        "Weekly Automated Backups",
                        "Free SSL Certificate",
                        "WP-CLI Access",
                        "Auto WordPress Updates",
                        "WP Admin Auto-Login"
                    ]
                },
                {
                    name: "Growth",
                    description: "Ideal for growing businesses & agencies",
                    monthlyPrice: "$14.99",
                    yearlyPrice: "$11.99",
                    renewalMonthlyPrice: "$14.99",
                    renewalYearlyPrice: "$11.99",
                    isPopular: true,
                    buttonText: "Get Started",
                    sites: 25,
                    diskGB: 250,
                    databases: 125,
                    phpWorkers: 40,
                    phpMemoryMB: 256,
                    phpMaxExecSec: 60,
                    uploadSizeMB: 64,
                    backups: "Daily",
                    staging: true,
                    cdn: true,
                    redis: true,
                    prioritySupport: false,
                    features: [
                        "25 WordPress Websites",
                        "250 GB NVMe SSD Storage",
                        "Unlimited Bandwidth",
                        "125 MySQL Databases",
                        "Unlimited Subdomains",
                        "40 PHP Workers",
                        "256 MB PHP Memory",
                        "Daily Automated Backups",
                        "Free SSL Certificate",
                        "Staging Environment",
                        "Free CDN",
                        "Redis Object Cache",
                        "WP-CLI Access",
                        "Auto WordPress Updates"
                    ]
                },
                {
                    name: "Professional",
                    description: "For power users & large-scale operations",
                    monthlyPrice: "$29.99",
                    yearlyPrice: "$23.99",
                    renewalMonthlyPrice: "$29.99",
                    renewalYearlyPrice: "$23.99",
                    isPopular: false,
                    buttonText: "Get Started",
                    sites: 50,
                    diskGB: 500,
                    databases: 250,
                    phpWorkers: 75,
                    phpMemoryMB: 512,
                    phpMaxExecSec: 120,
                    uploadSizeMB: 128,
                    backups: "Daily",
                    staging: true,
                    cdn: true,
                    redis: true,
                    prioritySupport: true,
                    features: [
                        "50 WordPress Websites",
                        "500 GB NVMe SSD Storage",
                        "Unlimited Bandwidth",
                        "250 MySQL Databases",
                        "Unlimited Subdomains",
                        "75 PHP Workers",
                        "512 MB PHP Memory",
                        "Daily Automated Backups",
                        "Free SSL Certificate",
                        "Staging Environment",
                        "Free CDN",
                        "Redis Object Cache",
                        "Priority Support",
                        "WP-CLI Access"
                    ]
                },
                {
                    name: "Agency",
                    description: "Built for high-traffic agencies & enterprises",
                    monthlyPrice: "$59.99",
                    yearlyPrice: "$47.99",
                    renewalMonthlyPrice: "$59.99",
                    renewalYearlyPrice: "$47.99",
                    isPopular: false,
                    buttonText: "Get Started",
                    sites: 100,
                    diskGB: 1000,
                    databases: 500,
                    phpWorkers: 100,
                    phpMemoryMB: 512,
                    phpMaxExecSec: 120,
                    uploadSizeMB: 256,
                    backups: "Daily + On-demand",
                    staging: true,
                    cdn: true,
                    redis: true,
                    prioritySupport: true,
                    features: [
                        "100 WordPress Websites",
                        "1 TB NVMe SSD Storage",
                        "Unlimited Bandwidth",
                        "500 MySQL Databases",
                        "Unlimited Subdomains",
                        "100 PHP Workers",
                        "512 MB PHP Memory",
                        "Daily + On-demand Backups",
                        "Free SSL Certificate",
                        "Staging Environment",
                        "Free CDN",
                        "Redis Object Cache",
                        "Priority Support",
                        "WP-CLI Access"
                    ]
                }
            ]
        },
        features: {
            title: "Why Choose Our WordPress Hosting?",
            subtitle: "Our WordPress hosting is specifically engineered for optimal performance, security, and ease of use",
            items: [
                { icon: "bolt", title: "Optimized Performance", desc: "Our servers are fine-tuned for WordPress with advanced caching, CDN integration, and optimized databases." },
                { icon: "shield-alt", title: "Enhanced Security", desc: "WordPress-specific security measures including malware scanning, firewall protection, and automatic updates." },
                { icon: "rocket", title: "1-Click WordPress", desc: "Install WordPress in seconds with our 1-click installer. No technical knowledge required." },
                { icon: "cloud-upload-alt", title: "Staging Environment", desc: "Test changes safely with our built-in staging environment before pushing to your live site." },
                { icon: "sync", title: "Automatic Backups", desc: "Daily automated backups with easy one-click restoration. Your data is always safe with us." },
                { icon: "headset", title: "WordPress Experts", desc: "Our support team consists of WordPress experts ready to help you with any WordPress-related issues." }
            ]
        },
        security: {
            title: "WordPress-Specific Security",
            subtitle: "Protect your WordPress site with our multi-layered security approach",
            items: [
                { icon: "shield-alt", title: "WordPress Firewall", desc: "Advanced web application firewall specifically configured for WordPress to block malicious traffic." },
                { icon: "bug", title: "Malware Scanning", desc: "Automated daily malware scans with immediate alerts and one-click removal for infected files." },
                { icon: "lock", title: "Brute Force Protection", desc: "Advanced protection against brute force attacks on your WordPress login page." }
            ],
            button: {
                text: "Explore Security Features",
                url: "/contact",
                show: true
            }
        },
        migration: {
            title: "Free WordPress Migration",
            subtitle: "We'll move your existing WordPress site to our platform for free. No downtime, no hassle.",
            desc: "We'll move your existing WordPress site to our platform for free. No downtime, no hassle.",
            features: [
                { icon: "sync", title: "Zero Downtime", desc: "Your site remains live during the migration process with no interruption to visitors." },
                { icon: "cogs", title: "Expert Migration", desc: "Our WordPress experts handle the entire migration process from start to finish." },
                { icon: "check-circle", title: "Post-Migration Testing", desc: "We thoroughly test your site after migration to ensure everything works perfectly." }
            ],
            button: {
                text: "Request Free Migration",
                url: "/contact",
                show: true
            }
        },
        cta: {
            title: "Ready to Supercharge Your WordPress Site?",
            subtitle: "Join thousands of WordPress users who have switched to Eccohost for faster loading times and better performance.",
            primaryBtn: { text: "Get Started Now", show: true, url: "#plans" },
            secondaryBtn: { text: "Free Migration", show: true, url: "/contact" }
        }
    },
    sharedHosting: {
        hero: {
            badge: "Best Value",
            title: "Fast & Reliable Shared Hosting",
            subtitle: "Perfect for personal websites, blogs, and small businesses with 99.9% uptime guarantee.",
            primaryBtn: { text: "Get Started", show: true, url: "#plans" },
            secondaryBtn: { text: "Learn More", show: true, url: "#features" }
        },
        pricing: {
            title: "Shared Hosting Plans",
            subtitle: "Choose the perfect plan for your website",
            plans: [
                {
                    name: "Grow",
                    description: "For Startup Websites",
                    monthlyPrice: "$0.90",
                    yearlyPrice: "$0.72",
                    renewalMonthlyPrice: "$0.90",
                    renewalYearlyPrice: "$0.72",
                    features: ["5 Webistes Hosted", "50 GB SSD Storage", "AutoBackup & Storage", "Free CDN", "Free SSL Certificate", "Free Malware Protection", "50 Email Accounts", "50 MySQL Databases", "Unlimited Subdomains", "Free App Installs"],
                    isPopular: false,
                    buttonText: "Get Started",
                    buttonUrl: "/order?plan=Grow&monthly=0.90&yearly=0.72&type=shared"
                },
                {
                    name: "Popular",
                    description: "For Medium Websites",
                    monthlyPrice: "$1.35",
                    yearlyPrice: "$1.08",
                    renewalMonthlyPrice: "$1.35",
                    renewalYearlyPrice: "$1.08",
                    features: ["10 Webistes Hosted", "100 GB SSD Storage", "AutoBackup & Storage", "Free CDN", "Free SSL Certificate", "Free Malware Protection", "100 Email Accounts", "100 MySQL Databases", "Unlimited Subdomains", "Free App Installs"],
                    isPopular: true,
                    buttonText: "Get Started",
                    buttonUrl: "/order?plan=Popular&monthly=1.35&yearly=1.08&type=shared"
                },
                {
                    name: "Business",
                    description: "For Business Websites",
                    monthlyPrice: "$1.64",
                    yearlyPrice: "$1.31",
                    renewalMonthlyPrice: "$1.64",
                    renewalYearlyPrice: "$1.31",
                    features: ["Unlimited Webistes Hosted", "Unlimited SSD Storage", "AutoBackup & Storage", "Free CDN", "Free SSL Certificate", "Free Malware Protection", "Unlimited Email Accounts", "Unlimited MySQL Databases", "Unlimited Subdomains", "Free App Installs"],
                    isPopular: false,
                    buttonText: "Get Started",
                    buttonUrl: "/order?plan=Business&monthly=1.64&yearly=1.31&type=shared"
                }
            ]
        },
        features: {
            title: "Shared Hosting Features",
            subtitle: "Everything you need to succeed online",
            items: [
                { icon: "tachometer-alt", title: "High Speed", desc: "LiteSpeed Web Server with LSCache for blazing fast load times." },
                { icon: "shield-alt", title: "Secure", desc: "Free SSL certificates and Imunify360 protection included." },
                { icon: "headset", title: "24/7 Support", desc: "Our expert team is always here to help you." }
            ]
        },
        technical: {
            title: "Technical Specifications",
            subtitle: "The specs that power your website",
            specs: ["PHP 8.x Support", "MySQL 8.0", "cPanel Control Panel", "Softaculous Installer"]
        },
        faq: {
            title: "Frequently Asked Questions",
            subtitle: "Answers to common questions about Shared Hosting",
            items: [
                { q: "What is Shared Hosting?", a: "Shared hosting is where multiple websites reside on a single web server connected to the Internet. It is generally the most economical option for hosting, as the overall cost of server maintenance is amortized over many customers." },
                { q: "Can I upgrade later?", a: "Yes, you can upgrade your plan at any time." }
            ]
        },
        cta: {
            title: "Start Your Website Today",
            subtitle: "Get online with our reliable shared hosting platform.",
            primaryBtn: { text: "Get Started", show: true, url: "#plans" }
        }
    },
    cloudHosting: {
        hero: {
            badge: "Cloud Power",
            title: "Managed Cloud Hosting",
            subtitle: "Experience the power of the cloud with the simplicity of shared hosting. Fully managed, scalable, and secure.",
            primaryBtn: { text: "View Plans", show: true, url: "#plans" },
            secondaryBtn: { text: "How it works", show: true, url: "#features" },
            highlights: [
                { icon: "rocket", text: "High Performance" },
                { icon: "expand-arrows-alt", text: "Instant Scaling" }
            ]
        },
        pricing: {
            title: "Cloud Hosting Plans",
            subtitle: "Dedicated resources for your high-traffic websites",
            plans: [
                {
                    name: "Cloud Starter",
                    description: "For growing websites",
                    monthlyPrice: "$9.99",
                    yearlyPrice: "$7.99",
                    renewalMonthlyPrice: "$9.99",
                    renewalYearlyPrice: "$7.99",
                    features: ["2 CPU Cores", "2GB RAM", "50GB NVMe Storage", "Free SSL & Domain", "Daily Backups"],
                    isPopular: false,
                    buttonText: "Get Started",
                    buttonUrl: "/order?plan=Cloud%20Starter&monthly=9.99&yearly=7.99&type=cloud"
                },
                {
                    name: "Cloud Business",
                    description: "For e-commerce & business",
                    monthlyPrice: "$19.99",
                    yearlyPrice: "$15.99",
                    renewalMonthlyPrice: "$19.99",
                    renewalYearlyPrice: "$15.99",
                    features: ["4 CPU Cores", "4GB RAM", "100GB NVMe Storage", "Free SSL & Domain", "Daily Backups", "Priority Support"],
                    isPopular: true,
                    buttonText: "Get Started",
                    buttonUrl: "/order?plan=Cloud%20Business&monthly=19.99&yearly=15.99&type=cloud"
                },
                {
                    name: "Cloud Enterprise",
                    description: "Maximum power & performance",
                    monthlyPrice: "$39.99",
                    yearlyPrice: "$31.99",
                    renewalMonthlyPrice: "$39.99",
                    renewalYearlyPrice: "$31.99",
                    features: ["8 CPU Cores", "8GB RAM", "200GB NVMe Storage", "Free SSL & Domain", "Daily Backups", "Dedicated IP"],
                    isPopular: false,
                    buttonText: "Get Started",
                    buttonUrl: "/order?plan=Cloud%20Enterprise&monthly=39.99&yearly=31.99&type=cloud"
                }
            ]
        },
        features: {
            title: "Why Go Cloud?",
            subtitle: "Enterprise-grade infrastructure for your mission-critical applications",
            items: [
                { icon: "server", title: "Dedicated Resources", desc: "RAM and CPU are dedicated to your account. No noisy neighbors." },
                { icon: "chart-line", title: "Auto-Scaling", desc: "Handle traffic spikes effortlessly with instant resource scaling." },
                { icon: "hdd", title: "NVMe Storage", desc: "Enterprise NVMe SSDs for lightning fast I/O performance." }
            ]
        },
        technical: {
            title: "Cloud Specifications",
            subtitle: "The hardware behind the performance",
            detailedGroups: [
                {
                    title: "Compute",
                    icon: "microchip",
                    items: ["Intel Xeon Gold Processors", "DDR4 ECC RAM", "KVM Virtualization"]
                },
                {
                    title: "Network",
                    icon: "network-wired",
                    items: ["10Gbps Uplink", "DDoS Protection", "Global CDN Included"]
                }
            ]
        },
        faq: {
            title: "Cloud Hosting FAQ",
            subtitle: "Common questions about our cloud platform",
            items: [
                { q: "How is this different from VPS?", a: "Cloud hosting is fully managed like shared hosting but with dedicated resources like a VPS. You get cPanel and don't need server administration skills." },
                { q: "Can I upgrade anytime?", a: "Yes, you can scale your CPU and RAM instantly from your dashboard without downtime." }
            ]
        },
        cta: {
            title: "Ready to Scale?",
            subtitle: "Deploy your cloud server in minutes.",
            primaryBtn: { text: "Deploy Now", show: true, url: "#plans" }
        }
    },
    vpsHosting: {
        hero: {
            badge: "Full Root Access",
            title: "High Performance VPS",
            subtitle: "Total control with high-performance SSD VPS hosting.",
            primaryBtn: { text: "Configure VPS", show: true, url: "#plans" }
        },
        pricing: {
            title: "VPS Plans",
            subtitle: "High performance compute instances",
            plans: [
                {
                    name: "VPS-1",
                    description: "Entry level",
                    monthlyPrice: "$15.00",
                    yearlyPrice: "$13.50",
                    renewalMonthlyPrice: "$15.00",
                    renewalYearlyPrice: "$13.50",
                    features: ["1 vCPU", "2 GB RAM", "30 GB NVMe", "2 TB Bandwidth"],
                    isPopular: false,
                    buttonText: "Deploy",
                    buttonUrl: "/order?plan=VPS-1&monthly=15.00&yearly=13.50&type=vps"
                },
                {
                    name: "VPS-2",
                    description: "Balanced power",
                    monthlyPrice: "$25.00",
                    yearlyPrice: "$22.50",
                    renewalMonthlyPrice: "$25.00",
                    renewalYearlyPrice: "$22.50",
                    features: ["2 vCPU", "4 GB RAM", "60 GB NVMe", "4 TB Bandwidth"],
                    isPopular: true,
                    buttonText: "Deploy",
                    buttonUrl: "/order?plan=VPS-2&monthly=25.00&yearly=22.50&type=vps"
                },
                {
                    name: "VPS-3",
                    description: "High performance",
                    monthlyPrice: "$45.00",
                    yearlyPrice: "$40.50",
                    renewalMonthlyPrice: "$45.00",
                    renewalYearlyPrice: "$40.50",
                    features: ["4 vCPU", "8 GB RAM", "120 GB NVMe", "8 TB Bandwidth"],
                    isPopular: false,
                    buttonText: "Deploy",
                    buttonUrl: "/order?plan=VPS-3&monthly=45.00&yearly=40.50&type=vps"
                },
                {
                    name: "VPS-4",
                    description: "Maximum power",
                    monthlyPrice: "$85.00",
                    yearlyPrice: "$76.50",
                    renewalMonthlyPrice: "$85.00",
                    renewalYearlyPrice: "$76.50",
                    features: ["8 vCPU", "16 GB RAM", "240 GB NVMe", "16 TB Bandwidth"],
                    isPopular: false,
                    buttonText: "Deploy",
                    buttonUrl: "/order?plan=VPS-4&monthly=85.00&yearly=76.50&type=vps"
                }
            ]
        },
        features: {
            title: "VPS Features",
            subtitle: "Built for developers",
            items: [
                { icon: "terminal", title: "Full Root Access", desc: "Install any software and configure your server exactly how you want." },
                { icon: "bolt", title: "Instant Provisioning", desc: "Your server is online and ready to use in minutes." },
                { icon: "shield-alt", title: "DDoS Protection", desc: "Advanced mitigation ensures your server stays online." }
            ]
        },
        osSection: {
            title: "Operating Systems",
            subtitle: "Choose your preferred distribution",
            items: [
                { name: "Ubuntu", icon: "ubuntu" },
                { name: "CentOS", icon: "centos" },
                { name: "Debian", icon: "linux" },
                { name: "Fedora", icon: "fedora" },
                { name: "Windows", icon: "windows" }
            ]
        },
        locations: {
            title: "Global Locations",
            subtitle: "Deploy near your users",
            items: [
                { city: "New York", country: "USA", flag: "us" },
                { city: "London", country: "UK", flag: "gb" },
                { city: "Frankfurt", country: "Germany", flag: "de" },
                { city: "Singapore", country: "Singapore", flag: "sg" }
            ]
        },
        management: {
            title: "Management Levels",
            subtitle: "Choose how much help you need",
            levels: [
                { title: "Self-Managed", price: "Free", features: ["Root Access", "Reboot/Reinstall", "Network Support"] },
                { title: "Fully Managed", price: "$29.99", features: ["Proactive Monitoring", "Security Updates", "Issue Resolution"] }
            ]
        },
        faq: {
            title: "VPS FAQ",
            subtitle: "Questions about our Virtual Private Servers",
            items: [
                { q: "Do I get root access?", a: "Yes, all VPS plans come with full root access." },
                { q: "Can I upgrade my plan?", a: "Yes, you can scale up your resources at any time without data loss." }
            ]
        },
        cta: {
            title: "Deploy Your VPS",
            subtitle: "Get started with high performance cloud compute.",
            primaryBtn: { text: "Deploy Now", show: true, url: "#plans" }
        }
    },
    resellerHosting: {
        hero: {
            badge: "Start Your Business",
            title: "White Label Reseller Hosting",
            subtitle: "Start your own web hosting company with our fully managed white-label reseller platform.",
            primaryBtn: { text: "View Plans", show: true, url: "#plans" },
            secondaryBtn: { text: "Learn More", show: true, url: "#features" }
        },
        pricing: {
            title: "Reseller Plans",
            subtitle: "Profitable plans to grow your business",
            plans: [
                {
                    name: "Reseller Starter",
                    description: "For new hosts",
                    monthlyPrice: "$19.99",
                    yearlyPrice: "$17.99",
                    renewalMonthlyPrice: "$19.99",
                    renewalYearlyPrice: "$17.99",
                    features: ["20 cPanel Accounts", "50 GB SSD Storage", "Free WHMCS", "Free SSL", "White Label"],
                    isPopular: false,
                    buttonText: "Order Now",
                    buttonUrl: "/order?plan=Reseller%20Starter&monthly=19.99&yearly=17.99&type=reseller"
                },
                {
                    name: "Reseller Plus",
                    description: "For growing hosts",
                    monthlyPrice: "$39.99",
                    yearlyPrice: "$35.99",
                    renewalMonthlyPrice: "$39.99",
                    renewalYearlyPrice: "$35.99",
                    features: ["50 cPanel Accounts", "100 GB SSD Storage", "Free WHMCS", "Free SSL", "White Label"],
                    isPopular: true,
                    buttonText: "Order Now",
                    buttonUrl: "/order?plan=Reseller%20Plus&monthly=39.99&yearly=35.99&type=reseller"
                },
                {
                    name: "Reseller Pro",
                    description: "For established hosts",
                    monthlyPrice: "$69.99",
                    yearlyPrice: "$62.99",
                    renewalMonthlyPrice: "$69.99",
                    renewalYearlyPrice: "$62.99",
                    features: ["100 cPanel Accounts", "200 GB SSD Storage", "Free WHMCS", "Free SSL", "White Label", "Dedicated IP"],
                    isPopular: false,
                    buttonText: "Order Now",
                    buttonUrl: "/order?plan=Reseller%20Pro&monthly=69.99&yearly=62.99&type=reseller"
                }
            ]
        },
        features: {
            title: "Reseller Features",
            subtitle: "Everything you need to sell hosting",
            items: [
                { icon: "user-secret", title: "100% White Label", desc: "Your clients will never know we exist. Use your own brand nameservers and logo." },
                { icon: "file-invoice-dollar", title: "Free WHMCS", desc: "Automate your billing and support with a free WHMCS license included on select plans." },
                { icon: "hdd", title: "SSD Storage", desc: "Fast and reliable storage for all your client accounts." }
            ]
        },
        technical: {
            title: "Platform Specifications",
            subtitle: "Built on a robust infrastructure",
            detailedGroups: [
                {
                    title: "Hardware",
                    icon: "server",
                    items: ["Intel Xeon Processors", "128GB DDR4 RAM", "Enterprise NVMe SSDs"]
                },
                {
                    title: "Software",
                    icon: "code",
                    items: ["CloudLinux OS", "cPanel/WHM", "LiteSpeed Web Server", "Imunify360"]
                }
            ]
        },
        faq: {
            title: "Reseller FAQ",
            subtitle: "Common questions about becoming a reseller",
            items: [
                { q: "Is it white label?", a: "Yes, our reseller hosting is 100% white label." },
                { q: "Do you handle support for my clients?", a: "No, you are responsible for providing first-line support to your clients. We support you." }
            ]
        },
        cta: {
            title: "Become a Hosting Provider",
            subtitle: "Start your hosting business today.",
            primaryBtn: { text: "Get Started", show: true, url: "#plans" }
        }
    },
    domains: {
        tlds: [
            { extension: ".com", price: "$12.99", renewalPrice: "$14.99", transferPrice: "", freeWithYearly: true },
            { extension: ".net", price: "$14.99", renewalPrice: "$16.99", transferPrice: "", freeWithYearly: false },
            { extension: ".org", price: "$13.99", renewalPrice: "$15.99", transferPrice: "", freeWithYearly: false },
            { extension: ".io",  price: "$39.99", renewalPrice: "$42.99", transferPrice: "", freeWithYearly: false },
            { extension: ".co",  price: "$24.99", renewalPrice: "$26.99", transferPrice: "", freeWithYearly: false },
            { extension: ".pk",  price: "$24.99", renewalPrice: "$26.99", transferPrice: "", freeWithYearly: false }
        ]
    },
    support: {
        title: "How can we help?",
        items: [
            { icon: "book", title: "Knowledge Base", desc: "Find answers in our detailed articles.", url: "https://www.eccohost.com/securedlogin/index.php?rp=/knowledgebase" },
            { icon: "ticket-alt", title: "Submit Ticket", desc: "Get help from our support team.", url: "/contact" },
            { icon: "comments", title: "Live Chat", desc: "Chat with us in real-time.", url: "#" }
        ],
        topics: [
            { icon: 'user-circle', title: 'My Account', desc: 'Login issues, profile settings', url: 'https://www.eccohost.com/securedlogin/clientarea.php' },
            { icon: 'file-invoice-dollar', title: 'Billing', desc: 'Invoices, payments, upgrades', url: 'https://www.eccohost.com/securedlogin/clientarea.php?action=invoices' },
            { icon: 'globe', title: 'Domains', desc: 'DNS, transfers, registration', url: 'https://www.eccohost.com/securedlogin/clientarea.php?action=domains' },
            { icon: 'server', title: 'Hosting', desc: 'cPanel, FTP, file management', url: 'https://www.eccohost.com/securedlogin/clientarea.php?action=products' },
            { icon: 'envelope', title: 'Email', desc: 'Setup, spam filters, webmail', url: 'https://www.eccohost.com/securedlogin/index.php?rp=/knowledgebase/3/Email' },
            { icon: 'wordpress', title: 'WordPress', desc: 'Installation, plugins, themes', isFab: true, url: 'https://www.eccohost.com/securedlogin/index.php?rp=/knowledgebase/4/WordPress' },
        ],
        popularArticles: [
            { title: "How to install WordPress", url: "#" },
            { title: "Configuring Email on iPhone", url: "#" },
            { title: "DNS Propagation", url: "#" }
        ]
    },
    contact: {
        header: {
            title: "Contact Us",
            subtitle: "We're here to help you 24/7"
        },
        info: {
            title: "Get in Touch",
            subtitle: "Reach out to us through any of these channels",
            details: [
                { icon: "envelope", title: "Email", text: "support@eccohost.com" },
                { icon: "phone", title: "Phone", text: "+1 (555) 123-4567" },
                { icon: "map-marker-alt", title: "Address", text: "123 Hosting Street, Tech City" }
            ],
            socialTitle: "Follow Us",
            socialLinks: [
                { icon: "facebook-f", url: "#" },
                { icon: "twitter", url: "#" },
                { icon: "instagram", url: "#" }
            ]
        }
    },
    about: {},
    terms: {
        header: {
            title: "Terms & Conditions",
            subtitle: "Please read our terms of service carefully before using our services."
        },
        sections: [
            {
                title: "Content Guidelines",
                content: "Guidelines for hosting content..."
            }
        ]
    },
    refundPolicy: {
        header: {
            title: "Refund Policy",
            subtitle: "Clear and transparent details about our refund process."
        },
        intro: {
            title: "Money Back Guarantee",
            text: "Details about refund guarantee..."
        },
        sections: [
            {
                icon: "percent",
                title: "Partial Refunds",
                text: "Details about partial refunds...",
                iconColor: "text-primary"
            }
        ],
        footer: {
            text: "Questions?",
            buttonText: "Contact Support",
            buttonUrl: "/contact"
        }
    }
};

export const defaultContentState = baseDefaultState;

interface ContentContextType {
    content: ContentState;
    updateContent: (newContent: ContentState) => Promise<void>;
    resetContent: () => void;
    syncWithDB: () => Promise<void>;
    isLoaded: boolean;
}

const ContentContext = createContext<ContentContextType | undefined>(undefined);

// Helper for deep merging states
const mergeState = (defaultState: any, savedState: any) => {
    const merged = { ...defaultState };
    
    for (const key in savedState) {
        if (
            Array.isArray(savedState[key]) &&
            Array.isArray(defaultState?.[key])
        ) {
            const defArr = defaultState[key];
            merged[key] = (savedState[key] as any[]).map((item: any, idx: number) => {
                const defItem = defArr[idx];
                if (
                    item && typeof item === 'object' && !Array.isArray(item) &&
                    defItem && typeof defItem === 'object' && !Array.isArray(defItem)
                ) {
                    return mergeState(defItem, item);
                }
                return item;
            });
        } else if (
            typeof savedState[key] === 'object' && 
            savedState[key] !== null && 
            !Array.isArray(savedState[key]) && 
            key in defaultState &&
            typeof defaultState[key] === 'object' && 
            !Array.isArray(defaultState[key])
        ) {
            merged[key] = mergeState(defaultState[key], savedState[key]);
        } else {
            merged[key] = savedState[key];
        }
    }
    return merged;
}

// --- Resilience Layer: withTimeout ---
const withTimeout = (promise: Promise<any>, ms: number = 10000) => {
    return Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), ms))
    ]);
};

const SESSION_CACHE_KEY = 'site_content_session';

export const ContentProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    // Use sessionStorage so the cache is scoped to the current browser session.
    // This means each new tab/page-reload always loads the latest content from Firebase,
    // eliminating the flash of stale content that occurred when localStorage held an old version.
    const [content, setContent] = useState<ContentState>(() => {
        try {
            const cached = sessionStorage.getItem(SESSION_CACHE_KEY);
            if (cached) {
                const parsed = JSON.parse(cached);
                if (typeof window !== 'undefined' && window.EccohostConfig?.whmcsUrl) {
                    parsed.global.whmcsUrl = window.EccohostConfig.whmcsUrl;
                }
                return parsed;
            }
        } catch {}
        return JSON.parse(JSON.stringify(baseDefaultState));
    });

    // isLoaded is true immediately if a session cache exists (same session = already confirmed by Firebase).
    // Otherwise false until Firebase responds — prevents rendering stale/default content.
    const [isLoaded, setIsLoaded] = useState<boolean>(() => {
        try { return sessionStorage.getItem(SESSION_CACHE_KEY) !== null; }
        catch { return false; }
    });

    useEffect(() => {
        const contentRef = ref(db, 'siteContent');
        const unsubscribe = onValue(contentRef, (snapshot) => {
            const data = snapshot.val();
            if (data) {
                const mergedContent = mergeState(baseDefaultState, data);
                if (typeof window !== 'undefined' && window.EccohostConfig?.whmcsUrl) {
                    mergedContent.global.whmcsUrl = window.EccohostConfig.whmcsUrl;
                }
                setContent(mergedContent);
                setIsLoaded(true);
                try { sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(mergedContent)); } catch {}
                // Keep localStorage in sync for admin CMS panel compatibility
                try { localStorage.setItem('site_content_cache', JSON.stringify(mergedContent)); } catch {}
            }
        });
        return () => unsubscribe();
    }, []);

    const updateContent = async (newContent: ContentState): Promise<void> => {
        const contentToSave = {
            ...newContent,
            metadata: {
                ...newContent.metadata,
                lastPublished: Date.now()
            }
        };
        setContent(contentToSave);
        try { sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(contentToSave)); } catch {}
        try { localStorage.setItem('site_content_cache', JSON.stringify(contentToSave)); } catch {}
        const contentRef = ref(db, 'siteContent');
        try {
            await withTimeout(set(contentRef, contentToSave), 10000);
        } catch (err) {
            console.error("Failed to save content to Firebase:", err);
            throw err;
        }
    };

    const syncWithDB = async () => {
        const contentRef = ref(db, 'siteContent');
        try {
            const snapshot: any = await withTimeout(get(contentRef), 10000);
            const data = snapshot.val();
            if (data) {
                const merged = mergeState(baseDefaultState, data);
                setContent(merged);
                try { sessionStorage.setItem(SESSION_CACHE_KEY, JSON.stringify(merged)); } catch {}
                try { localStorage.setItem('site_content_cache', JSON.stringify(merged)); } catch {}
            }
        } catch (err: any) {
            throw err;
        }
    };

    const resetContent = () => {
        if (window.confirm("Reset entire website content to default?")) {
            setContent(baseDefaultState);
            try { sessionStorage.removeItem(SESSION_CACHE_KEY); } catch {}
            try { localStorage.setItem('site_content_cache', JSON.stringify(baseDefaultState)); } catch {}
            set(ref(db, 'siteContent'), baseDefaultState);
        }
    };

    return (
        <ContentContext.Provider value={{ content, updateContent, resetContent, syncWithDB, isLoaded }}>
            {children}
        </ContentContext.Provider>
    );
};

export const useContent = () => {
    const context = useContext(ContentContext);
    if (context === undefined) {
        throw new Error('useContent must be used within a ContentProvider');
    }
    return context;
};
