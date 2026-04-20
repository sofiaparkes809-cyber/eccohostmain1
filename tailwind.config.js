/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./embed.html",
    "./src/**/*.{js,ts,jsx,tsx}",
    "./*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
    "./pages/**/*.{js,ts,jsx,tsx}",
    "./context/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'sans-serif'],
      },
      colors: {
        primary: '#41D067',      /* Vibrant Green from Logo */
        primaryDark: '#2DB851',  /* Slightly Darker Green for hovers */
        secondary: '#182035',    /* Dark Navy/Slate from Logo Text */
        accent: '#3B82F6',       /* Keep Blue as accent */
        light: '#F8FAFC'
      },
      animation: {
        'fade-in': 'fadeIn 0.8s ease-in-out',
        'slide-up': 'slideUp 0.8s ease-out',
        'bounce-slow': 'bounce 3s infinite',
        'pulse-slow': 'pulse 4s infinite',
        'float': 'float 6s ease-in-out infinite'
      },
      keyframes: {
        fadeIn: {
            '0%': { opacity: '0' },
            '100%': { opacity: '1' }
        },
        slideUp: {
            '0%': { transform: 'translateY(40px)', opacity: '0' },
            '100%': { transform: 'translateY(0)', opacity: '1' }
        },
        float: {
            '0%': { transform: 'translateY(0px)' },
            '50%': { transform: 'translateY(-15px)' },
            '100%': { transform: 'translateY(0px)' }
        }
      }
    },
  },
  plugins: [],
}