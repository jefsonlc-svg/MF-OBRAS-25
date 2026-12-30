# MF Obras 2.5 para importação compacta

O projeto contém somente arquivos na raiz para facilitar o envio. Importe todos juntos, sem a pasta externa. Não mescle com cópias incompletas. Use Node 24.

1. Execute `node restaurar.mjs` na raiz antes de conferir os módulos. O script extrai as pastas originais, sem rede nem dependências. Ele não substitui arquivos existentes. Mantenha partes.json e todos os mf-*.json.
2. Execute `npm ci`, `npm run lint`, `npm run build` e `npm run dev`. O último comando abre a prévia em 0.0.0.0 na porta 3000. O projeto também restaura as pastas automaticamente antes de dev, lint e build.
3. Confira a tela Entrar com Google. Siga LEIA_PRIMEIRO.txt para o Firebase antes de publicar. As regras e os dois bancos existentes devem ser preservados. Para produção, execute npm run build e npm start.

A primeira restauração deve ser feita em uma cópia nova. Se editar módulos depois, salve as pastas geradas no controle de versão antes de transferir o trabalho.
