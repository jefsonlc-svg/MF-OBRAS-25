import { initializeApp } from 'firebase/app'
import config from './financeiro/firebase-applet-config.json'
import schedule from './cronograma/firebase-applet-config.json'
if(config.projectId !== schedule.projectId || config.firestoreDatabaseId === schedule.firestoreDatabaseId)
  throw new Error('Verifique o projeto e os dois bancos do Firebase.')
export const app = initializeApp(config)
