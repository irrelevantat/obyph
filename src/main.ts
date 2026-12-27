import './style.css'
import { t } from './i18n'

const app = document.getElementById('app')
const title = document.createElement('h1')
title.textContent = t.appName
const text = document.createElement('p')
text.textContent = t.placeholder
app?.append(title, text)
