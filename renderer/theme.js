'use strict'
// Windows의 밝은·어두운 화면 설정을 따른다.
const dark = matchMedia('(prefers-color-scheme: dark)')
const applyTheme = () => document.body.classList.toggle('night-mode', dark.matches)
dark.addEventListener('change', applyTheme)
applyTheme()
