


start:
	/bin/bash dev.sh 

.PHONY: build
build:
	/bin/bash build.sh

testport:
	/bin/bash testport.sh

test:
	/bin/bash test.sh	

.PHONY: testall
testall:
	/bin/bash testall.sh	


# prettier ('!**/__linked' - don't walk into symlinked repositories, see build.sh)
style_check:
	/bin/bash node_modules/.bin/prettier --config prettier.config.cjs --check . '!**/__linked'

style_fix:
	/bin/bash node_modules/.bin/prettier --config prettier.config.cjs --write . '!**/__linked'

style_list:
	/bin/bash node_modules/.bin/prettier --config prettier.config.cjs --list-different . '!**/__linked'



# preprocessor:
# 	@node lib/preprocessor.js
