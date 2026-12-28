# Calorias na Foto

App de celular para fotografar um alimento e estimar as calorias. A IA identifica o alimento, faz até duas perguntas para acertar a porção e registra o resultado no diário do dia.

## O que já faz
- Foto pela câmera, imagem da galeria ou descrição por texto
- Calorias, proteína, carboidrato e gordura, item por item
- Perguntas de ajuste ("O pedaço era grande?") com recálculo
- Meta diária, total do dia e gráfico dos últimos 7 dias

## Como usar
1. Abra o endereço do app no celular (Chrome no Android, Safari no iPhone).
2. Em **Ajustes**, cole uma chave de API (Claude, ChatGPT, Gemini ou OpenRouter) e salve.
3. Toque em **+**, tire a foto e toque em **Calcular calorias**.
4. Para instalar: menu do navegador, **Adicionar à tela inicial**.

## Publicar
No GitHub: **Settings > Pages > Deploy from a branch > main / (root)**.

No plano gratuito do GitHub, o Pages só funciona com o repositório público.

## Limitações
- Os valores são estimativas e não substituem orientação de nutricionista.
- A chave e o diário ficam só no navegador do aparelho. A foto é enviada ao serviço de IA escolhido.
- Cada pessoa usa a própria chave. Para abrir o app ao público, é preciso um servidor que guarde a chave. Nunca coloque uma chave neste repositório.

## Créditos
Baseado no [NutriLens](https://github.com/TheTechBot/nutrilens), licença MIT. Veja [LICENSE](LICENSE).
