#!/bin/bash
# copia o app web para o site do painel
rm -rf /home/claude/painel/site && mkdir -p /home/claude/painel/site && cp -r /home/claude/app/www/* /home/claude/painel/site/ && touch /home/claude/painel/site/.nojekyll
