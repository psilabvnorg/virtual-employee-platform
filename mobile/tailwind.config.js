/** @type {import('tailwindcss').Config} */
// Màu theo theme: giá trị nằm trong biến CSS (src/index.css), đổi bằng data-theme="light" | "dark" trên <html>.
// Dạng "R G B" để dùng được độ trong suốt của Tailwind, ví dụ bg-ink/95, bg-fg/5, bg-accent/15.
const v = (name) => `rgb(var(--c-${name}) / <alpha-value>)`;

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: v('bg'), // nền trang
        app: v('bg'),
        surface: v('card'), // thẻ, ô nhập
        card: v('card'),
        muted: v('muted'), // viền ô nhập, nút phụ
        line: v('line'),
        accent: v('accent'),
        'on-accent': v('on-accent'), // chữ trên nền accent
        fg: v('fg'), // chữ chính
        fg2: v('fg2'), // chữ phụ đậm
        dim: v('dim'), // chữ mô tả
        faint: v('faint'), // chữ mờ, placeholder
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
    },
  },
  plugins: [],
};
