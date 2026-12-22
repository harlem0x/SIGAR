# SIGAR
Sistema Inteligente para Automação e Gerenciamento de Reuniões (UNI-CET) — cadastro por setor e cargo, agendamento de reuniões, convocações, lembretes e atas.

## Estrutura
```
sigar/
├── html/
│   └── index.html        página única (login/cadastro + painel completo)
├── css/
│   ├── base.css          variáveis, tema claro/escuro, estilos globais
│   ├── auth.css          tela de login e cadastro
│   ├── dashboard.css     painel, setores, reuniões, lembretes, tabelas e modais
│   └── responsive.css    telas pequenas
├── js/
│   ├── utils.js          ícones SVG, datas, exportação .ics, links E-mail/WhatsApp
│   ├── storage.js        setores/cargos padrão UNI-CET e persistência (localStorage)
│   ├── crypto.js         hash de senha (PBKDF2)
│   ├── auth.js           abas, cadastro dinâmico por setor/cargo e login
│   ├── sectors.js        criação, edição e exclusão de setores e cargos
│   ├── meetings.js       agendamento por setor/cargo/pessoas e atas
│   ├── reminders.js      convocações, lembretes no sistema, alertas automáticos, e-mail/WhatsApp
│   ├── dashboard.js      painel dinâmico, navegação, gestão de usuários e tema
│   └── main.js           inicialização
└── README.md
```

## Funcionalidades
- **Setores e Cargos**: já inicia com os setores e cargos da UNI-CET e permite criar, editar e remover setores e cargos livremente.
- **Cadastro por Setor e Cargo**: no registro de conta (e na tela de Usuários), o cargo é filtrado dinamicamente conforme o setor escolhido, com telefone/WhatsApp opcional para lembretes.
- **Marcação de Reuniões**: selecione convocados por **Setor inteiro**, por **Cargo específico** ou por **Pessoas individuais** (inclusive combinando os três), com prévia ao vivo dos convocados e exportação `.ics` para calendário.
- **Convocações e Lembretes**: notificações internas no sistema com contador no sino, alerta automático próximo ao horário da reunião, confirmação/recusa de presença e atalhos prontos para **E-mail (`mailto:`)** e **WhatsApp (`wa.me`)**.
- **Documentos e Histórico**: registro, edição e download (`.txt`) de atas vinculadas às reuniões.

## Como rodar localmente (com envio real de e-mail)
1. No terminal, entre na pasta `sigar` e instale as dependências (apenas na primeira vez):
   ```bash
   cd sigar
   npm install
   ```
2. Inicie o servidor local:
   ```bash
   npm start
   ```
3. Acesse `http://localhost:3000` no navegador.
4. Clique no ícone de **E-mail** no canto superior direito para configurar seu **Gmail (com Senha de app)** ou testar no **Modo Teste (Ethereal)** enviando um convite ou aviso de cancelamento.

## Observações
- Não há nenhum usuário pré-cadastrado: use a aba **Criar conta** (escolhendo seu setor e cargo).
- Setores, cargos, usuários, reuniões e atas ficam salvos localmente no navegador (`localStorage`).
- Credenciais SMTP ficam apenas no arquivo local `sigar/.env` (ignorado pelo `.gitignore`).
