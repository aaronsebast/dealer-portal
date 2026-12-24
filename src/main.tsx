import '@fontsource-variable/sofia-sans/wght.css'
import '@fontsource-variable/sofia-sans-extra-condensed/wght.css'
import './styles.css'
import { MotionConfig } from 'motion/react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <MotionConfig reducedMotion="user">
    <App />
  </MotionConfig>,
)
