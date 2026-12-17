/** @type {import('tailwindcss').Config} */
// 人生大树页自带的 Tailwind 工具层。preflight 关闭：宿主 life-os 有自己的 reset，
// 类名只在 src/pages/life-tree 下使用，不影响其他页面。
export default {
  content: ['./src/pages/life-tree/**/*.{ts,tsx}'],
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {
      colors: {
        tree: {
          ink: '#294437',
          sub: '#75877B',
          green: '#477B4B',
          deep: '#315C3A',
          btn: '#3F9142',
          gold: '#E7B84C',
          goldDeep: '#C99322',
          red: '#D9533C',
        },
      },
      fontFamily: {
        sans: [
          '"PingFang SC"',
          '"Noto Sans SC"',
          '"Microsoft YaHei"',
          '-apple-system',
          'BlinkMacSystemFont',
          '"Helvetica Neue"',
          'sans-serif',
        ],
      },
      borderRadius: {
        panel: '20px',
      },
      boxShadow: {
        glass: '0 8px 30px rgba(46,84,55,0.08)',
        glassStrong: '0 18px 50px rgba(46,84,55,0.16)',
      },
      transitionTimingFunction: {
        spring: 'cubic-bezier(0.34, 1.4, 0.5, 1)',
      },
    },
  },
  plugins: [],
};
