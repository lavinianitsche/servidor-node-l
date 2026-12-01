const path = require('path');
const express = require('express');
const mysql = require('mysql2');
const cors = require('cors');
const bcrypt = require('bcryptjs');

const app = express();
const port = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'C:/Users/escola/Documents/sleepStreet')));

const connection = mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: '',
    database: 'sleepstreet'
});

connection.connect((err) => {
    if (err) {
        console.error('erro ao conectar ao mysql: ', err.stack);
        return;
    }
    console.log('conectado ao mysql com sucesso!');

    const createTableQuery = `
      CREATE TABLE IF NOT EXISTS alunos(
        id INT AUTO_INCREMENT PRIMARY KEY,
        nome VARCHAR(255) NOT NULL
      )`;
    connection.query(createTableQuery, (err) => {
        if (err) {
            console.error('erro ao criar tabela: ', err.stack);
            return;
        }
    });

    const createTableBagagemQuery = `
      CREATE TABLE IF NOT EXISTS itens_bagagem (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nome_item VARCHAR(255) NOT NULL,
        clima VARCHAR(50),
        perfil VARCHAR(50),
        quantidade_por_dia INT DEFAULT 1
      )`;
    connection.query(createTableBagagemQuery, (err) => {
        if (err) {
            console.error('erro ao criar tabela: ', err.stack);
            return;
        }
    });

    const createTableEstabelecimento = `
      CREATE TABLE IF NOT EXISTS estabelecimento(
        id_estabelecimento INT AUTO_INCREMENT PRIMARY KEY,
        nome VARCHAR(150) NOT NULL,
        categoria VARCHAR(50) NOT NULL,
        faixa_preco VARCHAR(50) NOT NULL,
        avaliacao_media DECIMAL(3,2),
        latitude DECIMAL(10,8) NOT NULL,
        longitude DECIMAL(11,8) NOT NULL,
        horario_abertura TIME,
        horario_fechamento TIME,
        ativo BOOLEAN
      )`;
    connection.query(createTableEstabelecimento, (err) => {
        if (err) {
            console.error('erro ao criar tabela: ', err.stack);
            return;
        }
    });
});

function verificarMaiorIdade(dataNascimento) {
    const hoje = new Date();
    const [ano, mesNasc, dia] = dataNascimento.split('-').map(Number);
    let idade = hoje.getFullYear() - ano;
    const mes = (hoje.getMonth() + 1) - mesNasc;
    if (mes < 0 || (mes === 0 && hoje.getDate() < dia)) {
        idade--;
    }
    return idade >= 18 ? 1 : 0;
}

app.post('/cadastro', async (req, res) => {
    const { nome, email, senha, dataNascimento, emailResponsavel, consentimentoGeo } = req.body;

    if (!nome || !email || !senha || !dataNascimento) {
        return res.status(400).json({ erro: 'preencha todos os campos obrigatórios' });
    }

    try {
        const maiorIdade = verificarMaiorIdade(dataNascimento);
        let idResponsavelLegal = null;

        if (maiorIdade === 0) {
            if (!emailResponsavel) {
                return res.status(400).json({ erro: 'menores de idade necessitam obrigatoriamente do e-mail do responsável legal' });
            }

            const queryBusca = 'select id_usuario from usuario where email = ?';
            connection.query(queryBusca, [emailResponsavel], async (errBusca, resultadosBusca) => {
                if (errBusca) {
                    return res.status(500).json({ erro: 'erro interno ao validar responsável' });
                }
                if (resultadosBusca.length === 0) {
                    return res.status(400).json({ erro: 'e-mail do responsável legal não encontrado no sistema' });
                }

                idResponsavelLegal = resultadosBusca[0].id_usuario;
                await realizarInsercao(idResponsavelLegal);
            });
        } else {
            await realizarInsercao(null);
        }

        async function realizarInsercao(responsavelId) {
            const senhaHasheada = await bcrypt.hash(senha, 12);
            const query = 'insert into usuario (nome, email, senha_hash, data_nascimento, maior_idade, id_responsavel_legal, consentimento_lgpd_geo) values (?, ?, ?, ?, ?, ?, ?)';
            
            connection.query(
                query, 
                [nome, email, senhaHasheada, dataNascimento, maiorIdade, responsavelId, consentimentoGeo ? 1 : 0], 
                (err, result) => {
                    if (err) {
                        console.error("erro do mysql no cadastro:", err);
                        if (err.code === 'ER_DUP_ENTRY') {
                            return res.status(409).json({ erro: 'email já cadastrado' });
                        }
                        return res.status(500).json({ erro: 'erro ao cadastrar no banco' });
                    }
                    res.status(201).json({ id: result.insertId, nome, email, mensagem: "usuário cadastrado com sucesso!" });
                }
            );
        }

    } catch (erro) {
        console.error("erro interno no servidor:", erro);
        return res.status(500).json({ erro: 'erro interno no servidor' });
    }
});

app.post('/login', (req, res) => {
    const { email, senha } = req.body;

    if (!email || !senha) {
        return res.status(400).json({ erro: 'preencha todos os campos' });
    }

    const query = 'select id_usuario, nome, email, senha_hash from usuario where email = ?';
    
    connection.query(query, [email], async (err, results) => {
        if (err) {
            console.error("erro do mysql no login:", err);
            return res.status(500).json({ erro: 'erro ao fazer login' });
        }
        
        if (results.length === 0) {
            return res.status(401).json({ erro: 'email ou senha inválidos' });
        }

        const usuarioEncontrado = results[0];

        try {
            const senhaCorreta = await bcrypt.compare(senha, usuarioEncontrado.senha_hash);

            if (!senhaCorreta) {
                return res.status(401).json({ erro: 'email ou senha inválidos' });
            }

            res.json({ 
                mensagem: 'login ok', 
                usuario: {
                    id: usuarioEncontrado.id_usuario,
                    nome: usuarioEncontrado.nome,
                    email: usuarioEncontrado.email
                }
            });

        } catch (erro) {
            console.error("erro no comparar senhas:", erro);
            return res.status(500).json({ erro: 'erro interno ao validar senha' });
        }
    });
});

app.get('/home/:idUsuario', async (req, res) => {
    const { idUsuario } = req.params;
    const db = connection.promise();

    try {
        const [users] = await db.query('select nome, maior_idade from usuario where id_usuario = ?', [idUsuario]);
        if (users.length === 0) {
            return res.status(404).json({ erro: 'usuário não encontrado' });
        }
        const u = users[0];

        const [viagens] = await db.query(
            `select id_viagem, titulo_viagem, destino_cidade, destino_pais,
            tipo_viagem, data_inicio, data_fim, orcamento_total
            from viagem
            where id_viajante = ? and ativa = 1
            order by data_inicio asc
            limit 1`,
            [idUsuario]
        );

        if (viagens.length === 0) {
            return res.json({
                usuario: { nome: u.nome, maiorIdade: Boolean(u.maior_idade) },
                viagem: null,
                checklist: { total: 0, marcados: 0 },
                reembolsos: { emAnalise: 0 },
                despesas: []
            });
        }

        const v = viagens[0];

        const [despesas] = await db.query(
            `select categoria, descricao, valor_despesa, data_despesa
            from despesa_viagem
            where id_viagem = ?
            order by data_despesa desc`,
            [v.id_viagem]
        );

        const gasto = despesas.reduce((s, d) => s + Number(d.valor_despesa), 0);
        const ultimasDespesas = despesas.slice(0, 5).map((d) => ({
            categoria: d.categoria,
            descricao: d.descricao,
            valor: Number(d.valor_despesa)
        }));

        const [check] = await db.query(
            `select count(*) as total, coalesce(sum(item_checado), 0) as marcados
            from checklist_bagagem
            where id_viagem = ?`,
            [v.id_viagem]
        );
    
        const [reemb] = await db.query(
            `select count(*) as emAnalise
            from solicitacao_reembolso
            where id_viagem = ? and status in ('pendente', 'em_analise')`,
            [v.id_viagem]
        );

        res.json({
            usuario: {
                nome: u.nome,
                maiorIdade: Boolean(u.maior_idade)
            },
            viagem: {
                destino: v.destino_cidade,
                pais: v.destino_pais,
                titulo: v.titulo_viagem,
                periodo: `${formatarData(v.data_inicio)} - ${formatarData(v.data_fim)}`,
                tipo: v.tipo_viagem === 'negocios' ? 'Negócios' : 'Lazer',
                teto: Number(v.orcamento_total),
                gasto: Number(gasto.toFixed(2))
            },
            checklist: {
                total: Number(check[0].total),
                marcados: Number(check[0].marcados)
            },
            reembolsos: {
                emAnalise: Number(reemb[0].emAnalise)
            },
            despesas: ultimasDespesas
        });

    } catch (err) {
        console.error('erro em /home:', err);
        res.status(500).json({ erro: 'erro ao carregar home' });
    }
});

function formatarData(d) {
    if (typeof d === 'string' && d.includes('-')) {
        const [, mes, dia] = d.split('T')[0].split('-');
        return `${dia}/${mes}`;
    }
    const dt = new Date(d);
    return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

app.get('/alunos', (req, res) => {
    connection.query('SELECT * FROM alunos', (err, results) => {
        if (err) {
            return res.status(500).json({ erro: 'erro ao buscar alunos' });
        }
        res.json(results);
    });
});

app.get('/bagagem', (req, res) => {
    const { clima, perfil, duracao } = req.query;
    const dias = parseInt(duracao) || 1;

    const query = 'SELECT nome_item, quantidade_por_dia FROM itens_bagagem WHERE clima = ? OR perfil = ?';

    connection.query(query, [clima, perfil], (err, results) => {
        if (err) {
            return res.status(500).json({ erro: 'erro ao gerar lista de bagagem' });
        }

        const listaFinal = results.map(item => ({
            item: item.nome_item,
            quantidade: item.quantidade_por_dia * dias
        }));

        res.json(listaFinal);
    });
});

app.get('/estabelecimentos', (req, res) => {
    const { faixa_preco, categoria } = req.query;

    let query = 'SELECT * FROM estabelecimento WHERE ativo = true';
    const params = [];

    if (faixa_preco) {
        query += ' AND faixa_preco = ?';
        params.push(faixa_preco);
    }

    if (categoria) {
        query += ' AND categoria = ?';
        params.push(categoria);
    }

    query += ' ORDER BY avaliacao_media DESC';

    connection.query(query, params, (err, results) => {
        if (err) {
            return res.status(500).json({ erro: 'erro ao buscar estabelecimentos' });
        }
        res.json(results);
    });
});

app.listen(port, () => {
    console.log(`servidor rodando em http://localhost:${port}/`);
});