# SIGAR
Sistema Inteligente para Automação e Gerenciamento de Reuniões (UNI-CET) — protótipo de login, cadastro e painel.

## Estrutura
```
sigar/
├── html/
│   └── index.html        página única (login + painel)
├── css/
│   ├── base.css          variáveis, tema claro/escuro, estilos globais
│   ├── auth.css          tela de login e cadastro
│   ├── dashboard.css     painel, tabelas, avisos
│   └── responsive.css    telas pequenas
├── js/
│   ├── utils.js          ícones e funções auxiliares
│   ├── storage.js        usuários e sessão (localStorage/sessionStorage)
│   ├── crypto.js         hash de senha (PBKDF2)
│   ├── auth.js           abas, cadastro e login
│   ├── dashboard.js      painel e navegação
│   └── main.js           inicialização
└── README.md
``` 

## Instruçoes
- Não há nenhum usuário pré-cadastrado: use a aba de **Criar conta**.
- As contas ficam salvas só no navegador (sem back-end ainda).
- Reuniões e atividades do painel são dados de demonstração.